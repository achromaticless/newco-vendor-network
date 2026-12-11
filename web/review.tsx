import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BASES, type Basis, type Correction, type Draft, type Flag, type PriceItem, type VendorRecord } from '../server/types.ts';
import {
  ApiError, AS_OF, BASIS_LABEL, CATEGORIES, companyName, day, needsLicense, preparedBy, PriceCard, priceSentence,
  StatusBadges, TARGET_AREA, Title, type Api,
} from './shared.tsx';

type Props = { api: Api; id: number; staff: boolean; onApproved: (company: string) => void };

export function Review({ api, id, staff, onApproved }: Props) {
  const [record, setRecord] = useState<VendorRecord | null>(null);
  const [form, setForm] = useState<Draft | null>(null);
  const [areas, setAreas] = useState(''); // kept as typed text so commas can be entered
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  const load = (next: VendorRecord) => {
    setRecord(next);
    setForm(next.draft);
    setAreas(next.draft.serviceAreas.join(', '));
    setReason('');
  };
  useEffect(() => {
    api<VendorRecord>(`/records/${id}`).then(load, (e) => setError(e.message));
  }, [api, id]);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  if (!record || !form) return error ? <div role="alert" className="banner error">{error}</div> : <p>Loading…</p>;

  const edited: Draft = { ...form, serviceAreas: areas.split(',').map((a) => a.trim()).filter(Boolean) };
  const dirty = JSON.stringify(edited) !== JSON.stringify(record.draft);
  const set = (change: Partial<Draft>) => setForm({ ...form, ...change });

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (e) {
      const blockers = e instanceof ApiError ? e.blockers : [];
      setError([(e as Error).message, ...blockers].join(' '));
    }
    setBusy(false);
  };

  const save = () =>
    run(async () => {
      if (!reason.trim()) throw new Error('Give a reason for the change.');
      load(await api(`/records/${id}`, 'PUT', { draft: edited, reason }));
      setMessage('Correction saved.');
    });
  const verify = (evidence: 'insurance' | 'license', verified: boolean) =>
    run(async () => {
      load(await api(`/records/${id}/verify`, 'POST', { evidence, verified }));
      setMessage(verified ? `Marked ${evidence} as reviewed.` : `Removed the ${evidence} review.`);
    });
  const approve = () =>
    run(async () => {
      if (dirty) throw new Error('Save or discard your changes before approving.');
      const approved = await api<VendorRecord>(`/records/${id}/approve`, 'POST');
      onApproved(companyName(approved));
    });

  const draft = record.draft;
  const conflicted = new Set(draft.flags.filter((f) => f.type === 'conflict').map((f) => f.field));
  const citations = numberCitations(record.sourceText, [
    ...Object.entries(draft.sources),
    ...draft.pricing.map((p, i): [string, string] => [`pricing line ${i + 1}`, p.quote]),
    ['insurance', draft.insurance.quote],
    ['license', draft.license.quote],
  ]);

  const flagsFor = (match: (field: string) => boolean) => draft.flags.filter((f) => match(f.field));
  const inContact = (f: string) => ['company', 'contactName', 'email', 'phone'].includes(f);
  const inService = (f: string) => ['category', 'serviceAreas', 'availability'].includes(f);
  const inPricing = (f: string) => f.startsWith('pricing');
  const licensed = needsLicense(form.category);
  const otherFlags = flagsFor((f) => !inContact(f) && !inService(f) && !inPricing(f) && f !== 'insurance' && !(f === 'license' && licensed));

  const quote = (text: string) => {
    const n = citations.find((c) => c.quote === text)?.n;
    return text ? (
      <span className="cite">
        {n && <b>{n}</b>}
        <q>{text}</q>
      </span>
    ) : null;
  };

  const field = (key: 'company' | 'contactName' | 'email' | 'phone' | 'availability', label: string) => (
    <label>
      {label}
      <input value={form[key]} onChange={(e) => set({ [key]: e.target.value })} />
      {quote(draft.sources[key] ?? '')}
    </label>
  );

  const setPrice = (i: number, change: Partial<PriceItem>) =>
    set({ pricing: form.pricing.map((p, j) => (j === i ? { ...p, ...change } : p)) });
  const toAmount = (value: string) => (value === '' ? null : Number(value));

  const evidence = (kind: 'insurance' | 'license', title: string) => {
    const value = form[kind];
    const reviewer = kind === 'insurance' ? record.insuranceVerifiedBy : record.licenseVerifiedBy;
    const expired = !!draft[kind].expiry && draft[kind].expiry < AS_OF;
    const change = (c: Partial<Draft['insurance']>) => set({ [kind]: { ...value, ...c } });
    return (
      <fieldset className={`card${expired ? ' bad' : ''}`}>
        <legend>{title}</legend>
        <div className="row">
          {expired && <span className="badge error">Expired {day(draft[kind].expiry)}</span>}
          <span className={`badge ${reviewer ? 'ok' : 'warn'}`}>{reviewer ? `Reviewed by ${reviewer}` : 'Not reviewed'}</span>
        </div>
        <Flags flags={flagsFor((f) => f === kind)} />
        <div className="grid">
          <label>
            Reference
            <input value={value.reference} onChange={(e) => change({ reference: e.target.value })} />
          </label>
          <label>
            Expiry date
            <input type="date" value={value.expiry} onChange={(e) => change({ expiry: e.target.value })} />
          </label>
        </div>
        {quote(draft[kind].quote)}
        {staff && (
          <>
            <button type="button" disabled={busy || dirty || (!reviewer && !draft[kind].reference)} onClick={() => verify(kind, !reviewer)}>
              {reviewer ? `Undo ${kind} review` : `Mark ${kind} as reviewed`}
            </button>
            <p className="dim">A reference is not verification, and reviewing does not override an expired date.{dirty && ' Save your changes first.'}</p>
          </>
        )}
      </fieldset>
    );
  };

  return (
    <>
      <div className="row">
        <Title>{companyName(record)}</Title>
        <StatusBadges record={record} vendor={!staff} />
      </div>
      <p className="dim">{preparedBy(record)} · evaluated as of {day(AS_OF)}</p>

      {record.aiError && (
        <div className="banner error">
          <strong>AI couldn’t prepare this draft.</strong> Your text was saved. Fill in the fields below; review and approval work as usual.
          <div className="small">{record.aiError.slice(0, 200)}</div>
        </div>
      )}

      {staff && record.status === 'draft' && (
        <>
          <div className={`banner ${record.blockers.length ? 'error' : 'ok'}`}>
            {record.blockers.length ? (
              <>
                <strong>Can’t approve yet: {record.blockers.length} blocker(s)</strong>
                <ul>{record.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
              </>
            ) : (
              <strong>Ready to approve. All policy checks pass.</strong>
            )}
          </div>
          <Checklist record={record} />
        </>
      )}
      <Flags flags={otherFlags} />

      <div className="columns">
        <section className="source">
          <h2>Original text</h2>
          <p>{highlight(record.sourceText, citations, conflicted)}</p>
        </section>

        <div className="fields">
          {/* Vendors get the same view, read-only. The API is what actually blocks their edits. */}
          <fieldset className="plain" disabled={!staff || busy}>
            <fieldset className="card">
              <legend>Company and contact</legend>
              <Flags flags={flagsFor(inContact)} />
              <div className="grid">
                {field('company', 'Company')}
                {field('contactName', 'Contact name')}
                {field('email', 'Email')}
                {field('phone', 'Phone')}
              </div>
            </fieldset>

            <fieldset className="card">
              <legend>Service</legend>
              <Flags flags={flagsFor(inService)} />
              <div className="grid">
                <label>
                  Category
                  <select value={form.category} onChange={(e) => set({ category: e.target.value })}>
                    <option value="">Not stated</option>
                    {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                  </select>
                  {quote(draft.sources.category ?? '')}
                </label>
                <label>
                  Service areas (comma separated)
                  <input value={areas} onChange={(e) => setAreas(e.target.value)} />
                  {quote(draft.sources.serviceAreas ?? '')}
                </label>
              </div>
              {field('availability', 'Availability')}
            </fieldset>

            <fieldset className="card">
              <legend>Pricing</legend>
              <Flags flags={flagsFor(inPricing)} />
              {form.pricing.length === 0 && <p className="dim">No prices yet.</p>}
              {form.pricing.map((p, i) => (
                <div key={i} className="line">
                  <PriceCard price={p} />
                  {quote(p.quote)}
                  {staff && (
                    <details>
                      <summary>Edit price line {i + 1}</summary>
                      <div className="grid">
                        <label>Service<input value={p.service} onChange={(e) => setPrice(i, { service: e.target.value })} /></label>
                        <label>
                          Basis
                          <select
                            value={p.basis}
                            onChange={(e) => {
                              const basis = e.target.value as Basis;
                              setPrice(i, basis === 'quote_required' ? { basis, amount: null, amountMax: null } : { basis });
                            }}
                          >
                            {BASES.map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
                          </select>
                        </label>
                        <label>
                          Amount (USD)
                          <input type="number" min="0" step="any" disabled={p.basis === 'quote_required'} value={p.amount ?? ''} onChange={(e) => setPrice(i, { amount: toAmount(e.target.value) })} />
                        </label>
                        <label>
                          Maximum amount
                          <input type="number" min="0" step="any" disabled={p.basis === 'quote_required'} value={p.amountMax ?? ''} onChange={(e) => setPrice(i, { amountMax: toAmount(e.target.value) })} />
                        </label>
                        <label>
                          Unit
                          <select value={p.unit} onChange={(e) => setPrice(i, { unit: e.target.value as PriceItem['unit'] })}>
                            <option value="">None</option>
                            <option value="hour">hour</option>
                            <option value="visit">visit</option>
                          </select>
                        </label>
                        <label>Minimum<input value={p.minimum} onChange={(e) => setPrice(i, { minimum: e.target.value })} /></label>
                      </div>
                      <label>Qualifiers<input value={p.qualifiers} onChange={(e) => setPrice(i, { qualifiers: e.target.value })} /></label>
                      <label>Source quote<input value={p.quote} onChange={(e) => setPrice(i, { quote: e.target.value })} /></label>
                      <button type="button" onClick={() => set({ pricing: form.pricing.filter((_, j) => j !== i) })}>Remove price line {i + 1}</button>
                    </details>
                  )}
                </div>
              ))}
              {staff && (
                <button
                  type="button"
                  onClick={() => set({ pricing: [...form.pricing, { service: '', basis: 'quote_required', amount: null, amountMax: null, unit: '', minimum: '', qualifiers: '', quote: '' }] })}
                >
                  Add price
                </button>
              )}
            </fieldset>

            {evidence('insurance', 'Insurance')}
            {licensed ? evidence('license', 'License') : <p className="dim">This category does not require a license.</p>}
          </fieldset>

          {!form.serviceAreas.length && !areas && staff && <p className="dim">Approval needs explicit {TARGET_AREA} coverage.</p>}

          {staff && dirty && (
            <form
              className="card"
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
            >
              <label>
                Reason for the correction (required)
                <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
              </label>
              <div className="row">
                <button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Save corrections'}</button>
                <button type="button" onClick={() => load(record)}>Discard</button>
              </div>
            </form>
          )}

          <div role="status">{message && <div className="banner ok">{message}</div>}</div>
          {error && <div role="alert" tabIndex={-1} ref={errorRef} className="banner error">{error}</div>}

          {staff && record.status === 'draft' && (
            <button type="button" className="primary big" disabled={busy} onClick={approve}>Approve vendor</button>
          )}

          {record.corrections.length > 0 && <History corrections={record.corrections} />}
        </div>
      </div>
    </>
  );
}

function Flags({ flags }: { flags: Flag[] }): ReactNode {
  return flags.map((f, i) => (
    <div key={i} className={`flag ${f.type}`}>
      <strong>{f.type === 'conflict' ? 'Conflict' : 'Missing'}:</strong> {f.message}
    </div>
  ));
}

function Checklist({ record: { draft, blockers } }: { record: VendorRecord }) {
  const blocked = (start: string) => blockers.some((b) => b.startsWith(start));
  const items: [string, boolean][] = [
    ['Contact', !blocked('Company') && !blocked('Contact')],
    ['Category', !blocked('Service category')],
    ['Coverage', !blocked('Explicit')],
    ['Pricing', !blocked('At least one pricing')],
    ['Insurance', !blocked('Insurance')],
  ];
  if (needsLicense(draft.category)) items.push(['License', !blocked('License')]);
  return (
    <ul className="checklist" aria-label="Approval checklist">
      {items.map(([name, ok]) => (
        <li key={name} className={ok ? 'ok' : 'error'}>
          <span aria-hidden="true">{ok ? '✓' : '✕'}</span> <strong>{name}</strong> {ok ? 'Complete' : 'Blocked'}
        </li>
      ))}
    </ul>
  );
}

type Citation = { quote: string; fields: string[]; at: number; n: number };

/** Numbers each distinct quote in the order it appears in the source. */
function numberCitations(source: string, cited: [string, string][]): Citation[] {
  const byQuote = new Map<string, string[]>();
  for (const [field, quote] of cited) {
    if (quote && source.includes(quote)) byQuote.set(quote, [...(byQuote.get(quote) ?? []), field]);
  }
  return [...byQuote]
    .map(([quote, fields]) => ({ quote, fields, at: source.indexOf(quote), n: 0 }))
    .sort((a, b) => a.at - b.at)
    .map((c, i) => ({ ...c, n: i + 1 }));
}

/** Source text with quotes marked. React escapes it, so packet content is never treated as HTML. */
function highlight(source: string, citations: Citation[], conflicted: Set<string>): ReactNode[] {
  const out: ReactNode[] = [];
  let end = 0;
  for (const c of citations) {
    if (c.at < end) continue; // overlaps the previous mark; it keeps its number next to the field
    out.push(
      source.slice(end, c.at),
      <mark key={c.n} className={c.fields.some((f) => conflicted.has(f)) ? 'conflict' : undefined}>
        {c.quote}
        <sup>{c.n}</sup>
      </mark>,
    );
    end = c.at + c.quote.length;
  }
  out.push(source.slice(end));
  return out;
}

function show(field: string, value: any): string {
  if (field === 'pricing') return (value as PriceItem[]).map(priceSentence).join(' | ') || 'None';
  if (field === 'insurance' || field === 'license') return [value.reference, value.expiry].filter(Boolean).join(', expires ') || 'None';
  return (Array.isArray(value) ? value.join(', ') : value) || 'Empty';
}

function History({ corrections }: { corrections: Correction[] }) {
  return (
    <section className="card">
      <h2>Correction history</h2>
      {corrections.map((c) => (
        <dl key={c.id}>
          <dt>Field</dt><dd>{c.field}</dd>
          <dt>Original suggestion</dt><dd>{show(c.field, c.original)}</dd>
          <dt>Corrected value</dt><dd>{show(c.field, c.corrected)}</dd>
          <dt>Source</dt><dd>{c.source || 'No quote'}</dd>
          <dt>Reason</dt><dd>{c.reason}</dd>
          <dt>By</dt><dd>{c.actor}, {new Date(c.createdAt).toLocaleString('en-US')}</dd>
        </dl>
      ))}
    </section>
  );
}
