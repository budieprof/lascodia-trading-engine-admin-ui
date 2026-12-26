import { Injectable, inject } from '@angular/core';
import { type Observable, map } from 'rxjs';

import { ApiService } from '@core/api/api.service';
import type { ResponseData } from '@core/api/api.types';

import { attributionOf } from '../model/lab-wire';
import type { LabAttribution, LabAttributionWire } from '../types/lab.types';
import { LAB_BASE } from './lab-api.service';

/**
 * `OpenAlphaLabInvestigationCommand` (engine `AlphaLabInvestigationsApi.cs` at 808961136). The window is development
 * data only: both ends or neither. `requestKey` (≤ 120, `[A-Za-z0-9._:-]`) re-finds the same investigation.
 */
export interface OpenLabInvestigationCommand {
  questionId: number;
  mandateId: number;
  /** The frozen `ri-design/1` record (its registered minimum useful gain is the outcome bar). */
  designRecordId: number;
  kind: 'FailureAttribution' | 'Calibration' | 'SyntheticRecovery';
  subjectKind: 'Campaign' | 'Attempt' | 'Design' | 'Strategy' | 'CalibrationRun';
  subjectId: number;
  windowFromUtc?: string;
  windowToUtc?: string;
  comparisonCampaignId?: number;
  requestKey?: string;
}

/** `AlphaLabOpenResultDto`: Queued, or Refused as a duplicate (RI-10's precheck) with the reason; `existing` = re-found. */
export interface LabOpenResult {
  investigationId: number;
  status: 'Queued' | 'Refused' | (string & {});
  reason: string | null;
  existing: boolean;
}

/**
 * `AttributeAlphaLabCommand`. Synchronous on the engine: it runs the 2ⁿ recorded coalition replays inside the request.
 * `requestKey` (E11, 1–120, `[A-Za-z0-9._:-]`): the same key and body answer the stored attribution with
 * `existing: true` (a `Running` row while another request still runs it); the same key with another body is `-11`
 * `request-key-conflict…`; a key whose row does not exist yet is `-11` `attribution-busy…` (nothing ran). After a
 * timeout the same key resumes the earlier request. An engine without E11 ignores the member.
 */
export interface AttributeLabCommand {
  subjectKind: 'Design' | 'Attempt' | 'Strategy';
  subjectId: number;
  comparisonCampaignId?: number;
  investigationId?: number;
  fromUtc: string;
  toUtc: string;
  requestKey?: string;
}

/** An attribution as answered by `POST attributions`: the record, and whether the request key re-found it (E11). */
export type LabAttributionAnswer = LabAttribution & { existing: boolean };

const SILENT = { silent: true } as const;

/** Only the members that are set: the body says exactly what the caller chose. */
function defined<T extends object>(o: T): T {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== ''),
  ) as T;
}

function openResultOf(w: unknown): LabOpenResult | null {
  if (!w || typeof w !== 'object') return null;
  const o = w as Record<string, unknown>;
  const id = Number(o['investigationId'] ?? o['id']);
  if (!Number.isFinite(id) || id <= 0) return null;
  return {
    investigationId: id,
    status: typeof o['status'] === 'string' ? (o['status'] as string) : 'Queued',
    reason: typeof o['reason'] === 'string' ? (o['reason'] as string) : null,
    existing: o['existing'] === true,
  };
}

/**
 * The laboratory's two commissioning writes (`lab.investigate`), shared by the Studio and the chart (P2-B). Silent: each
 * caller words its own states. Neither ever retries: an attribution may already have recorded its trials when the
 * transport fails, so the caller re-reads instead (P2-PLAN rule 12).
 */
@Injectable({ providedIn: 'root' })
export class LabCommandsService {
  private readonly api = inject(ApiService);

  /**
   * `POST alpha-lab/investigations`. A duplicate is answered `status:false`, `-11`, WITH the stored Refused record in
   * `data`, so the record is kept on a refusal too (unlike the reads, whose refusals carry no data).
   */
  openInvestigation(cmd: OpenLabInvestigationCommand): Observable<ResponseData<LabOpenResult>> {
    return this.api
      .post<ResponseData<unknown>>(`${LAB_BASE}/investigations`, defined(cmd), SILENT)
      .pipe(map((r) => ({ ...r, data: openResultOf(r?.data) })));
  }

  /**
   * `POST alpha-lab/attributions`, mapped through `attributionOf` plus E11's `existing` (false when not sent). A refusal
   * passes through with no data and the engine's message.
   */
  attribute(cmd: AttributeLabCommand): Observable<ResponseData<LabAttributionAnswer>> {
    return this.api
      .post<ResponseData<LabAttributionWire & { existing?: boolean }>>(
        `${LAB_BASE}/attributions`,
        defined(cmd),
        SILENT,
      )
      .pipe(
        map((r) => ({
          ...r,
          data:
            r && r.status !== false && r.data
              ? { ...attributionOf(r.data), existing: r.data.existing === true }
              : null,
        })),
      );
  }
}
