import { useEffect, useRef, type ReactNode } from 'react';
import policy from '../data/demo_policy.json';
import type { Basis, PriceItem, User, VendorRecord } from '../server/types.ts';

export type Session = { token: string; user: User };
export type Api = <T>(path: string, method?: string, body?: unknown) => Promise<T>;

export class ApiError extends Error {
  status: number;
  blockers: string[];
  constructor(status: number, message: string, blockers: string[] = []) {
    super(message);
    this.status = status;
    this.blockers = blockers;
  }
}

export async function request<T>(token: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(0, 'Could not reach the server.');
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'Something went wrong.', data.blockers);
  return data as T;
}

export const AS_OF = policy.as_of_date;
export const CATEGORIES = policy.service_categories;
export const TARGET_AREA = policy.target_service_area;
export const needsLicense = (category: string) => policy.license_required_categories.includes(category);

const DATE: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' };
/** Date-only strings are shown in UTC so they do not shift a day west of Greenwich. */
export const day = (iso: string) =>
  iso ? new Date(iso).toLocaleDateString('en-US', iso.length === 10 ? { ...DATE, timeZone: 'UTC' } : DATE) : '';

export const BASIS_LABEL: Record<Basis, string> = {
  hourly: 'Hourly',
  per_visit: 'Per visit',
  starting_at: 'Starting at',
  estimate_range: 'Estimate range',
  quote_required: 'Quote required',
};

const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

/** A price is never shown as a bare number: amount, unit and basis stay together. */
export function priceAmount(p: PriceItem): string {
  if (p.basis === 'quote_required') return 'Quote required';
  if (p.amount === null) return 'No amount stated';
  const amount = p.amountMax !== null ? `${usd(p.amount)}–${usd(p.amountMax)}` : usd(p.amount);
  return `${p.basis === 'starting_at' ? 'From ' : ''}${amount}${p.unit ? ` per ${p.unit}` : ''}`;
}

export const priceSentence = (p: PriceItem) =>
  [`${p.service || 'Service'}: ${priceAmount(p)} (${BASIS_LABEL[p.basis]})`, p.minimum && `Minimum: ${p.minimum}`, p.qualifiers]
    .filter(Boolean)
    .join('. ');

export function PriceCard({ price }: { price: PriceItem }) {
  return (
    <div className="price">
      <div className="row">
        <span className="badge dark">{BASIS_LABEL[price.basis]}</span>
        <strong>{price.service || 'Service'}</strong>
      </div>
      <div className="amount">{priceAmount(price)}</div>
      {price.minimum && <div>Minimum: {price.minimum}</div>}
      {price.qualifiers && <div className="dim">{price.qualifiers}</div>}
    </div>
  );
}

/** Moves focus to the page title on every screen change, so keyboard and screen reader users follow along. */
export function Title({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <h1 ref={ref} tabIndex={-1}>
      {children}
    </h1>
  );
}

export const companyName = (r: VendorRecord) => r.draft.company || 'Untitled submission';

export const preparedBy = (r: VendorRecord) =>
  r.aiError ? 'AI failed, manual entry' : r.mode === 'live' ? `Live AI · ${r.promptVersion}` : r.mode === 'fixture' ? `Fixture · ${r.promptVersion}` : 'Manual';

export function StatusBadges({ record, vendor }: { record: VendorRecord; vendor?: boolean }) {
  return (
    <span className="row">
      {record.status === 'approved' ? (
        <span className="badge ok">Approved</span>
      ) : (
        <span className="badge warn">{vendor ? 'Waiting for review' : 'Draft'}</span>
      )}
      {record.mode === 'fixture' && <span className="badge simulated">SIMULATED</span>}
    </span>
  );
}
