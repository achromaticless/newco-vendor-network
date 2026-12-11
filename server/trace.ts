// Runs the live agent on one sample packet and saves the real tool trace to docs/.  Usage: npm run trace -- VN-003
import { mkdirSync, writeFileSync } from 'node:fs';
import packets from '../data/vendor_packets.json' with { type: 'json' };
import { prepareDraft } from './agent.ts';
import type { PromptVersion } from './types.ts';

const id = process.argv[2] ?? 'VN-003';
const version = (process.argv[3] ?? 'v2') as PromptVersion;
const packet = packets.find((p) => p.packet_id === id);
if (!packet) throw new Error(`Unknown packet ${id}`);

const { draft, model, trace } = await prepareDraft(packet.text, 'live', version);
mkdirSync('docs/traces', { recursive: true });
const file = `docs/traces/${id}-${version}.json`;
writeFileSync(file, JSON.stringify({ packet: id, model, recordedAt: new Date().toISOString(), trace, draft }, null, 2) + '\n');
console.log(`Saved ${file}`);
console.log(JSON.stringify(draft, null, 2));
