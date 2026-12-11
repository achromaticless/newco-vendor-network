// Creating and reading vendor records. Shared by the API and the seed script.
import type { DatabaseSync } from 'node:sqlite';
import { fixtureDraft } from './fixtures.ts';
import { approvalBlockers, checkCitations, emptyDraft, parseDraft } from './policy.ts';
import type { Draft, Mode, PromptVersion, VendorRecord } from './types.ts';

function prepareDraft(text: string, mode: Mode): { draft: Draft; model: string } {
  if (mode === 'live') throw new Error('The live model is not available yet.');
  return { draft: checkCitations(parseDraft(fixtureDraft(text)), text), model: 'SIMULATED fixture' };
}

/** A model failure still saves the source with an empty draft, so staff can fill it in by hand. */
export function createRecord(db: DatabaseSync, vendorId: string, text: string, mode: Mode, promptVersion: PromptVersion) {
  let draft = emptyDraft();
  let model: string | null = null;
  let aiError: string | null = null;
  if (mode !== 'manual') {
    try {
      ({ draft, model } = prepareDraft(text, mode));
    } catch (error) {
      aiError = (error as Error).message;
    }
  }
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO records (vendor_id, source_text, draft, suggestion, mode, prompt_version, model, ai_error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      vendorId,
      text,
      JSON.stringify(draft),
      model ? JSON.stringify(draft) : null,
      mode,
      mode === 'manual' ? null : promptVersion,
      model,
      aiError,
      new Date().toISOString(),
    );
  return Number(lastInsertRowid);
}

export function toRecord(db: DatabaseSync, row: any): VendorRecord {
  const draft: Draft = JSON.parse(row.draft);
  return {
    id: row.id,
    vendorId: row.vendor_id,
    sourceText: row.source_text,
    status: row.status,
    draft,
    mode: row.mode,
    promptVersion: row.prompt_version,
    model: row.model,
    aiError: row.ai_error,
    insuranceVerifiedBy: row.insurance_verified_by,
    licenseVerifiedBy: row.license_verified_by,
    approvedBy: row.approved_by,
    approvedAt: row.approved_at,
    createdAt: row.created_at,
    blockers: approvalBlockers(draft, { insurance: !!row.insurance_verified_by, license: !!row.license_verified_by }),
    corrections: db
      .prepare('SELECT * FROM corrections WHERE record_id = ? ORDER BY id')
      .all(row.id)
      .map((c: any) => ({
        id: c.id,
        field: c.field,
        original: JSON.parse(c.original),
        corrected: JSON.parse(c.corrected),
        source: c.source,
        reason: c.reason,
        actor: c.actor,
        createdAt: c.created_at,
      })),
  };
}
