/**
 * What the study editor asks before a consequential one-click action (review 2026-12-16: "Open in notebook", "Release
 * this trial", run "Cancel", "Archive" and "Fork" fired on one click). Each question says what will happen and what it
 * costs or changes, in the engine's terms (`docs/claude/research-studio.md`). Pure, so the wording is tested.
 */

export interface ConfirmCopy {
  title: string;
  message: string;
  /** Consequences, one per line. */
  details: string[];
  confirmLabel: string;
  /** The safe button's words when "Cancel" would be ambiguous (re-review B7: cancelling a run). Default "Cancel". */
  cancelLabel?: string;
  variant: 'primary' | 'destructive';
  /**
   * Re-review B3: the confirmation must read the organisation's notebook quota first (`app-rs-notebook-quota-gate`);
   * confirm stays disabled while it loads, when it is full and when it could not be read.
   */
  notebookQuota?: boolean;
}

export function notebookConfirm(
  study: { id: number; name: string } | null,
  minutes: number | null = null,
): ConfirmCopy {
  const lifetime = minutes == null ? 'the server’s maximum lifetime' : `${minutes} minutes`;
  return {
    title: 'Start a notebook session?',
    message: study
      ? `Starts a managed Python notebook session bound to study #${study.id} “${study.name}”.`
      : 'Starts a managed Python notebook session (not bound to a study).',
    details: [
      `An isolated kernel with the Research Studio client starts now; it counts against your organisation’s notebook quota (active sessions and kernel CPU-minutes) until it is stopped or expires (${lifetime}).`,
      'Its only credential is a token of yours limited to reading studies and running research; the token is shown once, here.',
      'Stop it from the Notebooks list when you are done.',
    ],
    confirmLabel: 'Start the session',
    variant: 'primary',
    notebookQuota: true,
  };
}

export function cancelRunConfirm(run: {
  id: number;
  status: string;
  revisionNumber: number;
  progressDone: number;
  progressTotal: number;
}): ConfirmCopy {
  const done =
    run.progressTotal > 0 ? ` (${run.progressDone} of ${run.progressTotal} steps done)` : '';
  return {
    title: `Cancel run #${run.id}?`,
    message:
      run.status === 'Queued'
        ? `Run #${run.id} of revision ${run.revisionNumber} is still queued: it is withdrawn and never starts.`
        : `Run #${run.id} of revision ${run.revisionNumber}${done} stops at its next checkpoint.`,
    details: [
      'Trials that already finished are kept; the rest are not computed.',
      'A cancelled run cannot be resumed. “Run again” submits the same revision as a new run (identical finished fits are reused).',
      'Every configuration tried still counts toward the study’s trial history.',
    ],
    confirmLabel: `Cancel run #${run.id}`,
    cancelLabel: 'Keep running',
    variant: 'destructive',
  };
}

export function releaseTrialConfirm(
  trial: { id: number; key: string },
  symbol: string | null,
): ConfirmCopy {
  return {
    title: `Release trial ${trial.key}?`,
    message: `Queues a release build of trial #${trial.id} (${trial.key})${symbol ? `, scoring ${symbol}` : ''}.`,
    details: [
      'The candidate is refit at the training cutoff (the development cutoff while the study family’s holdout is unspent) and checked for parity; this uses worker time.',
      'The release starts as Building, then Validated (or Rejected when parity fails). Nothing is scored and no session reads it until you start shadow.',
      'A release never activates a strategy.',
    ],
    confirmLabel: 'Queue the release',
    variant: 'primary',
  };
}

export function archiveConfirm(
  study: { id: number; name: string },
  archived: boolean,
): ConfirmCopy {
  return archived
    ? {
        title: `Archive “${study.name}”?`,
        message: `Study #${study.id} becomes read-only and is hidden from the studies list unless “Show archived” is on.`,
        details: [
          'Its revisions, runs, trials, releases and history are kept; nothing is deleted.',
          'Editing, freezing and new runs are refused until it is restored (from this History tab).',
        ],
        confirmLabel: 'Archive the study',
        variant: 'destructive',
      }
    : {
        title: `Restore “${study.name}”?`,
        message: `Study #${study.id} becomes editable again and shows in the studies list.`,
        details: [],
        confirmLabel: 'Restore the study',
        variant: 'primary',
      };
}

/** What a fork copies (engine `ForkResearchStudyCommandHandler`). */
export interface ForkRequest {
  /** Null: the saved server draft. */
  revisionId: number | null;
  revisionNumber: number | null;
  revisionNote: string | null;
}

export function forkDefaultName(studyName: string): string {
  return `${studyName} (fork)`.slice(0, 200);
}

export function forkCopy(
  req: ForkRequest,
  ctx: { studyId: number; draftVersion: number; dirty: boolean; private: boolean },
): { title: string; message: string; details: string[]; unsavedWarning: string | null } {
  const source =
    req.revisionId === null
      ? `the saved draft of study #${ctx.studyId} (draft v${ctx.draftVersion} as stored on the server)`
      : `frozen revision ${req.revisionNumber ?? '?'}${req.revisionNote ? ` “${req.revisionNote}”` : ''} of study #${ctx.studyId}`;
  return {
    title:
      req.revisionId === null
        ? 'Fork the saved draft?'
        : `Fork revision ${req.revisionNumber ?? ''}?`,
    message: `Creates a new study, owned by you, whose draft is a copy of ${source}: the study document and the feature program, and the description.`,
    details: [
      'Not copied: revisions, runs, trials, releases, shares and history — the fork starts with none.',
      'It records its ancestry and belongs to the same study family: holdouts already spent stay spent for it.',
      ctx.private ? 'Like this study it is private.' : 'It is never more visible than this study.',
      'This study is not changed. The editor opens the fork.',
    ],
    unsavedWarning:
      req.revisionId === null && ctx.dirty
        ? 'This editor has unsaved edits. They are NOT part of the fork, which copies the draft as saved on the server — save first to include them.'
        : null,
  };
}
