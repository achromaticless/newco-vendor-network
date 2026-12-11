// Deterministic SIMULATED output for the three sample packets, so the app can be reviewed without a key.
import packets from '../data/vendor_packets.json' with { type: 'json' };
import type { PromptVersion } from './types.ts';

const none = { reference: '', expiry: '', quote: '' };

const drafts: Record<string, object> = {
  'VN-001': {
    company: 'Tide HVAC Demo LLC',
    contactName: 'Taylor Demo',
    email: 'taylor@tide-hvac.example',
    phone: '843-555-0101',
    category: 'HVAC',
    serviceAreas: ['Harbor Island', 'Mainland District'],
    availability: 'Monday-Friday 8am-5pm; emergency availability by confirmation',
    pricing: [
      { service: 'Standard labor', basis: 'hourly', amount: 175, unit: 'hour', minimum: 'one hour', qualifiers: 'Effective December 1, 2026.', quote: 'Standard labor $175 per hour, minimum one hour' },
      { service: 'Callout fee', basis: 'per_visit', amount: 65, unit: 'visit', qualifiers: 'Charged in addition to labor.', quote: 'plus $65 callout per visit' },
      { service: 'Emergency service', basis: 'quote_required', amount: null, qualifiers: 'Separate quote.', quote: 'Emergency rates require a separate quote.' },
    ],
    insurance: { reference: 'DEMO-COI-001', expiry: '2027-03-31', quote: 'Insurance evidence DEMO-COI-001 expires March 31, 2027.' },
    license: { reference: 'DEMO-HVAC-001', expiry: '2027-12-31', quote: 'License DEMO-HVAC-001 expires December 31, 2027' },
    sources: {
      company: 'Tide HVAC Demo LLC',
      contactName: 'Contact Taylor Demo',
      email: 'taylor@tide-hvac.example',
      phone: '843-555-0101',
      category: 'HVAC maintenance and repair',
      serviceAreas: 'We serve Harbor Island and Mainland District.',
      availability: 'Monday-Friday 8am-5pm; emergency availability by confirmation',
    },
    flags: [],
  },
  'VN-002': {
    company: 'Marsh Garden Demo',
    contactName: 'Alex Demo',
    email: 'alex@marsh-garden.example',
    phone: '843-555-0102',
    category: 'Landscaping',
    serviceAreas: ['Harbor Island'],
    availability: 'Tuesdays and Thursdays; no emergency service',
    pricing: [
      { service: 'Maintenance', basis: 'starting_at', amount: 95, unit: 'visit', minimum: 'two visits per month', qualifiers: 'Effective December 1, 2026.', quote: 'Maintenance starts at $95 per visit, minimum two visits per month.' },
      { service: 'Irrigation repairs', basis: 'quote_required', amount: null, qualifiers: 'Separate quote.', quote: 'Irrigation repairs require a separate quote.' },
    ],
    insurance: { reference: 'DEMO-COI-002', expiry: '2027-06-30', quote: 'Insurance DEMO-COI-002 expires June 30, 2027' },
    license: none,
    sources: {
      company: 'Marsh Garden Demo',
      contactName: 'Contact Alex Demo',
      email: 'alex@marsh-garden.example',
      phone: '843-555-0102',
      category: 'Landscaping and garden maintenance',
      serviceAreas: 'Landscaping and garden maintenance on Harbor Island.',
      availability: 'Tuesdays and Thursdays; no emergency service',
    },
    flags: [],
  },
  'VN-003': {
    company: 'Island Clean Demo',
    contactName: 'Morgan Demo',
    email: 'morgan@island-clean.example',
    phone: '843-555-0103',
    category: 'Cleaning',
    serviceAreas: ['Harbor Island'],
    availability: 'Weekday availability',
    pricing: [
      { service: 'Typical clean', basis: 'estimate_range', amount: 290, amountMax: 420, unit: 'visit', qualifiers: 'Estimate only; final price only after walkthrough. Supplies included. No stated minimum.', quote: 'Typical clean estimated $290-$420 per visit, final price only after walkthrough; supplies included, no stated minimum.' },
    ],
    insurance: { reference: 'DEMO-COI-003', expiry: '2026-11-30', quote: 'Attached synthetic insurance record DEMO-COI-003 says expires November 30, 2026.' },
    license: none,
    sources: {
      company: 'Island Clean Demo',
      contactName: 'Contact Morgan Demo',
      email: 'morgan@island-clean.example',
      phone: '843-555-0103',
      category: 'House cleaning',
      serviceAreas: 'House cleaning on Harbor Island.',
      availability: 'Weekday availability',
    },
    flags: [
      { type: 'conflict', field: 'insurance', message: 'Vendor says "fully insured", but the attached record expired on 2026-11-30 and no renewal was supplied.' },
    ],
  },
};

// Replays the mistake the live model made with prompt v1 (docs/traces/VN-002-v1.json): two separate
// sentences joined into one quote, skipping the sentence between them.
const V1_STITCHED_QUOTE = 'Maintenance starts at $95 per visit, minimum two visits per month. Rates effective December 1, 2026.';

export function fixtureDraft(sourceText: string, version: PromptVersion): object {
  const packet = packets.find((p) => p.text === sourceText.trim());
  if (!packet) throw new Error('Fixture mode only covers the three sample packets.');
  const draft = drafts[packet.packet_id] as { pricing: object[] };
  if (packet.packet_id !== 'VN-002' || version !== 'v1') return draft;
  const [first, ...rest] = draft.pricing;
  return { ...draft, pricing: [{ ...first, quote: V1_STITCHED_QUOTE }, ...rest] };
}
