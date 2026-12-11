export const BASES = ['hourly', 'per_visit', 'starting_at', 'estimate_range', 'quote_required'] as const;
export type Basis = (typeof BASES)[number];

export type PriceItem = {
  service: string;
  basis: Basis;
  amount: number | null; // null = no amount stated. Never filled in by guessing.
  amountMax: number | null; // upper bound of a range
  unit: '' | 'hour' | 'visit';
  minimum: string; // e.g. "two visits per month"
  qualifiers: string; // conditions, extra fees, effective date
  quote: string; // verbatim source text
};

export type Credential = { reference: string; expiry: string; quote: string };

export type Flag = { type: 'missing' | 'conflict'; field: string; message: string };

export const TEXT_FIELDS = ['company', 'contactName', 'email', 'phone', 'category', 'availability'] as const;

/** Empty string means "not stated". */
export type Draft = {
  company: string;
  contactName: string;
  email: string;
  phone: string;
  category: string;
  serviceAreas: string[];
  availability: string;
  pricing: PriceItem[];
  insurance: Credential;
  license: Credential;
  sources: Record<string, string>; // field name -> verbatim source quote
  flags: Flag[];
};

export type Mode = 'live' | 'fixture' | 'manual';
export type PromptVersion = 'v1' | 'v2';

export type Correction = {
  id: number;
  field: string;
  original: unknown;
  corrected: unknown;
  source: string;
  reason: string;
  actor: string;
  createdAt: string;
};

export type VendorRecord = {
  id: number;
  vendorId: string;
  sourceText: string;
  status: 'draft' | 'approved';
  draft: Draft;
  mode: Mode;
  promptVersion: PromptVersion | null;
  model: string | null;
  aiError: string | null;
  insuranceVerifiedBy: string | null;
  licenseVerifiedBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
  blockers: string[]; // why it cannot be approved yet
  corrections: Correction[];
};

export type User = { id: number; username: string; role: 'vendor' | 'staff'; vendorId: string | null };
