// Deterministic rules: input validation and the approval policy. No AI in this file.
import policy from '../data/demo_policy.json' with { type: 'json' };
import { BASES, TEXT_FIELDS, type Draft, type Flag, type PriceItem } from './types.ts';

export { policy };

export class ValidationError extends Error {
  status = 400;
}

const fail = (message: string): never => {
  throw new ValidationError(message);
};

function str(value: unknown, name: string): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') fail(`${name} must be text`);
  const s = (value as string).trim();
  if (s.length > 500) fail(`${name} is too long`);
  return s;
}

function money(value: unknown, name: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) fail(`${name} must be a positive number or empty`);
  return value as number;
}

function isoDate(value: unknown, name: string): string {
  const s = str(value, name);
  // Round-trip rejects impossible dates such as 2027-02-30.
  if (s && !(/^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toJSON()?.startsWith(s))) {
    fail(`${name} must be a real date as YYYY-MM-DD`);
  }
  return s;
}

const obj = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value.slice(0, 30) : []);

function priceItem(value: unknown, i: number): PriceItem {
  const p = obj(value);
  const label = `Price line ${i + 1}`;
  const basis = BASES.find((b) => b === p.basis) ?? fail(`${label}: choose a pricing basis`);
  const amount = money(p.amount, `${label} amount`);
  const amountMax = money(p.amountMax, `${label} maximum`);
  if (basis === 'quote_required' && (amount !== null || amountMax !== null)) fail(`${label}: "quote required" cannot have an amount`);
  if (amountMax !== null && (amount === null || amountMax < amount)) fail(`${label}: the maximum needs a lower amount below it`);
  return {
    service: str(p.service, `${label} service`),
    basis,
    amount,
    amountMax,
    unit: p.unit === 'hour' || p.unit === 'visit' ? p.unit : '',
    minimum: str(p.minimum, `${label} minimum`),
    qualifiers: str(p.qualifiers, `${label} qualifiers`),
    quote: str(p.quote, `${label} source`),
  };
}

/** Single gate for every draft, whether it came from the model or a person. */
export function parseDraft(value: unknown): Draft {
  const d = obj(value);
  const text = Object.fromEntries(TEXT_FIELDS.map((f) => [f, str(d[f], f)])) as Record<(typeof TEXT_FIELDS)[number], string>;
  if (text.category && !policy.service_categories.includes(text.category)) {
    fail(`category must be one of: ${policy.service_categories.join(', ')}`);
  }
  if (text.email && !/^\S+@\S+\.\S+$/.test(text.email)) fail('email is not valid');
  const credential = (v: unknown, name: string) => ({
    reference: str(obj(v).reference, `${name} reference`),
    expiry: isoDate(obj(v).expiry, `${name} expiry`),
    quote: str(obj(v).quote, `${name} source`),
  });
  return {
    ...text,
    serviceAreas: list(d.serviceAreas).map((a) => str(a, 'service area')).filter(Boolean),
    pricing: list(d.pricing).map(priceItem),
    insurance: credential(d.insurance, 'insurance'),
    license: credential(d.license, 'license'),
    sources: Object.fromEntries(Object.entries(obj(d.sources)).slice(0, 30).map(([k, v]) => [k, str(v, `source for ${k}`)])),
    flags: list(d.flags).map((f): Flag => {
      const flag = obj(f);
      return {
        type: flag.type === 'conflict' ? 'conflict' : 'missing',
        field: str(flag.field, 'flag field'),
        message: str(flag.message, 'flag message'),
      };
    }),
  };
}

export const emptyDraft = (): Draft => parseDraft({});

const CITATION_FLAG = 'The cited text was not found in the original source.';

/** Flags any citation that is not literally in the source, so the reviewer does not trust it. */
export function checkCitations(draft: Draft, sourceText: string): Draft {
  const cited: [string, string][] = [
    ...Object.entries(draft.sources),
    ...draft.pricing.map((p, i): [string, string] => [`pricing line ${i + 1}`, p.quote]),
    ['insurance', draft.insurance.quote],
    ['license', draft.license.quote],
  ];
  const flags = cited
    .filter(([, quote]) => quote && !sourceText.includes(quote))
    .map(([field]): Flag => ({ type: 'conflict', field, message: CITATION_FLAG }));
  // Recomputed each time, so a corrected quote clears its flag. The model's own flags are kept.
  return { ...draft, flags: [...draft.flags.filter((f) => f.message !== CITATION_FLAG), ...flags] };
}

/** Valid through the expiry date, inclusive. Compared with the policy date, not today. */
export const isExpired = (expiry: string) => expiry < policy.as_of_date;

/** The approval policy. An empty list means the record can be approved. */
export function approvalBlockers(draft: Draft, verified: { insurance: boolean; license: boolean }): string[] {
  const blockers: string[] = [];
  if (!draft.company) blockers.push('Company name is missing.');
  if (!draft.contactName || !(draft.email || draft.phone)) blockers.push('Contact name plus email or phone is required.');
  if (!draft.category) blockers.push('Service category is missing.');
  if (!draft.serviceAreas.some((a) => a.toLowerCase() === policy.target_service_area.toLowerCase())) {
    blockers.push(`Explicit ${policy.target_service_area} coverage is required.`);
  }
  if (draft.pricing.length === 0) blockers.push('At least one pricing basis is required ("quote required" is acceptable).');

  const needed: ('insurance' | 'license')[] = ['insurance'];
  if (policy.license_required_categories.includes(draft.category)) needed.push('license');
  for (const kind of needed) {
    const { reference, expiry } = draft[kind];
    const Kind = kind === 'insurance' ? 'Insurance' : 'License';
    if (!reference) blockers.push(`${Kind} evidence is missing.`);
    else if (!expiry) blockers.push(`${Kind} expiry date is missing and needs review.`);
    else if (isExpired(expiry)) blockers.push(`${Kind} expired on ${expiry} (as of ${policy.as_of_date}).`);
    else if (!verified[kind]) blockers.push(`${Kind} evidence has not been verified by staff.`);
  }
  return blockers;
}
