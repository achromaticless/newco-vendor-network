import { StrictMode, useCallback, useEffect, useState, type FormEvent } from 'react';
import { createRoot } from 'react-dom/client';
import type { Mode, PromptVersion, User, VendorRecord } from '../server/types.ts';
import { Review } from './review.tsx';
import {
  ApiError, AS_OF, companyName, day, needsLicense, preparedBy, PriceCard, request, StatusBadges, Title,
  type Api, type Session,
} from './shared.tsx';
import './styles.css';

// No router: the prototype has four screens and a state variable is enough.
type Screen = { name: 'list' } | { name: 'intake' } | { name: 'approved' } | { name: 'review'; id: number };

function App() {
  const [session, setSession] = useState<Session | null>(() => JSON.parse(sessionStorage.getItem('session') ?? 'null'));
  const [screen, setScreen] = useState<Screen>({ name: 'list' });
  const [notice, setNotice] = useState('');

  const signIn = (next: Session | null) => {
    if (next) sessionStorage.setItem('session', JSON.stringify(next));
    else sessionStorage.removeItem('session');
    setSession(next);
    setScreen({ name: 'list' });
    setNotice('');
  };

  const api: Api = useCallback(
    async <T,>(path: string, method?: string, body?: unknown) => {
      try {
        return await request<T>(session!.token, path, method, body);
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) signIn(null);
        throw error;
      }
    },
    [session],
  );

  if (!session) return <Login onSignIn={signIn} />;
  const { user } = session;
  const staff = user.role === 'staff';
  const go = (next: Screen, message = '') => {
    setScreen(next);
    setNotice(message);
  };
  const nav = (name: 'list' | 'intake' | 'approved', label: string) => (
    <button type="button" className="nav" aria-current={screen.name === name ? 'page' : undefined} onClick={() => go({ name })}>
      {label}
    </button>
  );

  return (
    <div className="shell">
      <aside>
        <div className="brand">Vendor Network</div>
        <nav aria-label="Main">
          {nav('list', staff ? 'Review queue' : 'My submissions')}
          {staff ? nav('approved', 'Approved vendors') : nav('intake', 'New intake')}
        </nav>
        <div className="who">
          <strong>{user.username}</strong>
          <button type="button" className="link" onClick={() => signIn(null)}>
            {staff ? 'Reviewer' : 'Vendor'} · Sign out
          </button>
        </div>
      </aside>
      <main>
        <div role="status">{notice && <div className="banner ok">{notice}</div>}</div>
        {screen.name === 'list' && <List api={api} user={user} go={go} />}
        {screen.name === 'intake' && <Intake api={api} go={go} />}
        {screen.name === 'approved' && <Approved api={api} />}
        {screen.name === 'review' && (
          <Review
            key={screen.id}
            api={api}
            id={screen.id}
            staff={staff}
            onApproved={(name) => go({ name: 'approved' }, `${name} approved. It is now on the list.`)}
          />
        )}
      </main>
    </div>
  );
}

function Login({ onSignIn }: { onSignIn: (s: Session) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const login = async (name: string, secret: string) => {
    setError('');
    try {
      onSignIn(await request<Session>('', '/login', 'POST', { username: name, password: secret }));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="login">
      <section className="hero">
        <div className="brand">Vendor Network</div>
        <h1>Hire vendors you’ve actually checked.</h1>
        <ol>
          <li>Paste the vendor’s text. It is kept as written.</li>
          <li>AI drafts the record, with a source quote for every field.</li>
          <li>Staff verify and approve. AI never approves.</li>
        </ol>
      </section>
      <section className="card">
        <h2>Sign in</h2>
        <p className="dim">Demo accounts. All data is fictional.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void login(username, password);
          }}
        >
          <label>
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          {error && <div role="alert" className="banner error">{error}</div>}
          <button className="primary">Sign in</button>
        </form>
        <p className="dim">Or pick a demo account</p>
        <div className="row">
          {['vendor-a', 'vendor-b', 'staff'].map((name) => (
            <button type="button" key={name} onClick={() => void login(name, `demo-${name}`)}>
              {name}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

function useRecords(api: Api) {
  const [records, setRecords] = useState<VendorRecord[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<VendorRecord[]>('/records').then(setRecords, (e) => setError(e.message));
  }, [api]);
  return { records, error };
}

function List({ api, user, go }: { api: Api; user: User; go: (s: Screen) => void }) {
  const { records, error } = useRecords(api);
  const staff = user.role === 'staff';
  const sorted = [...(records ?? [])].sort((a, b) => Number(a.status === 'approved') - Number(b.status === 'approved'));
  const drafts = sorted.filter((r) => r.status === 'draft');

  return (
    <>
      <Title>{staff ? 'Review queue' : 'My submissions'}</Title>
      <p className="dim">{staff ? `Drafts first. Evaluated as of ${day(AS_OF)}.` : 'You only see your own. Staff review and approve.'}</p>
      {error && <div role="alert" className="banner error">{error}</div>}
      {!records && !error && <p>Loading…</p>}
      {records?.length === 0 && (
        <p>
          No submissions yet.{' '}
          {!staff && (
            <button type="button" className="link" onClick={() => go({ name: 'intake' })}>
              New intake
            </button>
          )}
        </p>
      )}
      {staff && !!records?.length && (
        <>
          <div className="counters">
            <div><strong>{drafts.filter((r) => !r.blockers.length).length}</strong>Ready to approve</div>
            <div><strong>{drafts.filter((r) => r.blockers.length).length}</strong>Need attention</div>
            <div><strong>{records.length - drafts.length}</strong>Approved</div>
          </div>
          <div className="card table">
            <table>
              <thead>
                <tr><th>Company</th><th>Category</th><th>Status</th><th>Needs attention</th><th>Prepared by</th></tr>
              </thead>
              <tbody>
                {sorted.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <button type="button" className="link" onClick={() => go({ name: 'review', id: r.id })}>{companyName(r)}</button>
                      <div className="dim">{r.vendorId}</div>
                    </td>
                    <td>{r.draft.category || '—'}</td>
                    <td><StatusBadges record={r} /></td>
                    <td>
                      {r.status === 'approved' ? 'Nothing' : r.blockers.length ? `${r.blockers.length} blocker${r.blockers.length > 1 ? 's' : ''}` : 'Ready to approve'}
                      {r.draft.flags.length > 0 && <div className="dim">{r.draft.flags.length} AI alert(s)</div>}
                    </td>
                    <td>{preparedBy(r)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {!staff &&
        sorted.map((r) => (
          <button type="button" key={r.id} className="card item" onClick={() => go({ name: 'review', id: r.id })}>
            <span>
              <strong>{companyName(r)}</strong>
              <span className="dim"> · Sent {day(r.createdAt)}</span>
            </span>
            <StatusBadges record={r} vendor />
          </button>
        ))}
    </>
  );
}

const MODES: [Mode, string, string][] = [
  ['live', 'Live AI', 'A real model reads the text and proposes fields.'],
  ['fixture', 'Fixture', 'SIMULATED output for the sample packets. Works without an API key.'],
  ['manual', 'Manual', 'No AI. Staff fill in the fields.'],
];

function Intake({ api, go }: { api: Api; go: (s: Screen, message?: string) => void }) {
  const [text, setText] = useState('');
  const [mode, setMode] = useState<Mode>('live');
  const [promptVersion, setPromptVersion] = useState<PromptVersion>('v2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setError('Paste the vendor packet first.');
    setBusy(true);
    setError('');
    try {
      const record = await api<VendorRecord>('/records', 'POST', { text, mode, promptVersion });
      go(
        { name: 'list' },
        record.aiError
          ? 'Submission saved. The AI could not prepare a draft, so staff will fill it in.'
          : 'Submission received. Staff will review it before anything is approved.',
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <>
      <Title>New intake</Title>
      <p className="dim">Paste your email or note. AI only prepares a draft; staff approve.</p>
      <form className="card" onSubmit={submit}>
        <label>
          Vendor packet
          <textarea rows={10} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} />
        </label>
        <fieldset>
          <legend>How to prepare the draft</legend>
          {MODES.map(([value, label, help]) => (
            <label key={value} className="choice">
              <input type="radio" name="mode" checked={mode === value} onChange={() => setMode(value)} />
              <span><strong>{label}</strong> <span className="dim">{help}</span></span>
            </label>
          ))}
        </fieldset>
        {mode !== 'manual' && (
          <label className="narrow">
            Prompt version
            <select value={promptVersion} onChange={(e) => setPromptVersion(e.target.value as PromptVersion)}>
              <option value="v2">v2 (current)</option>
              <option value="v1">v1 (previous)</option>
            </select>
          </label>
        )}
        {error && <div role="alert" className="banner error">{error}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Preparing draft…' : 'Prepare draft'}</button>
      </form>
    </>
  );
}

function Approved({ api }: { api: Api }) {
  const { records, error } = useRecords(api);
  const approved = records?.filter((r) => r.status === 'approved') ?? [];
  return (
    <>
      <Title>Approved vendors</Title>
      <p className="dim">Vendors you can hire.</p>
      {error && <div role="alert" className="banner error">{error}</div>}
      {records && approved.length === 0 && <p>No approved vendors yet.</p>}
      {approved.map((r) => (
        <section key={r.id} className="card">
          <h2>{r.draft.company}</h2>
          <p className="dim">{[r.draft.category, r.draft.serviceAreas.join(', '), r.draft.availability].filter(Boolean).join(' · ')}</p>
          <div className="prices">{r.draft.pricing.map((p, i) => <PriceCard key={i} price={p} />)}</div>
          <p>
            Insurance to {day(r.draft.insurance.expiry)}
            {needsLicense(r.draft.category) && ` · License to ${day(r.draft.license.expiry)}`}
          </p>
          <p>{[r.draft.contactName, r.draft.email, r.draft.phone].filter(Boolean).join(' · ')}</p>
          <p className="dim">Approved by {r.approvedBy} on {day(r.approvedAt ?? '')}</p>
        </section>
      ))}
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
