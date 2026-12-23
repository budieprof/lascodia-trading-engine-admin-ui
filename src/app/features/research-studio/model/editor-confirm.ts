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
  /**
   * Console UX redesign (kit §10): an irreversible or live-affecting action also needs this word typed (`app-typed-confirm`);
   * confirm stays disabled until it matches, and no error shows before anything is typed.
   */
  word?: string;
  /** An audit reason the engine records with the action (sent only when the action sends one). */
  reason?: { label: string; required: boolean };
  /** A sentence the person ticks to acknowledge (e.g. live sessions will read this release). */
  ack?: string;
  /** A test id on the consequences list (kept from the inline confirmations this replaces). */
  testId?: string;
}

/** Discarding the edits this browser kept: they are deleted from this browser for good. */
export function discardRecoveryConfirm(savedAtText: string): ConfirmCopy {
  return {
    title: 'Discard the recovered edits?',
    message: `Deletes the unsaved edits this browser kept from ${savedAtText}.`,
    details: [
      'Only this browser’s copy is deleted; the saved draft and every revision stay as they are.',
      'Cannot be undone. “Compare” first keeps them as a copy under History instead.',
    ],
    confirmLabel: 'Discard the edits',
    variant: 'destructive',
  };
}

/** Replacing the document and program with the worked example (an undoable, unsaved draft edit). */
export function resetTemplateConfirm(): ConfirmCopy {
  return {
    title: 'Reset to the worked example?',
    message:
      'Replaces the study document AND the feature program in the editor with the worked example.',
    details: [
      'Your current document and program are replaced in the editor (not yet saved).',
      'Undo (⌘Z / Ctrl+Z) brings them back; the saved draft and revisions are untouched until you save.',
    ],
    confirmLabel: 'Replace with the example',
    variant: 'destructive',
  };
}

/** Loading a frozen revision into the editor (an undoable, unsaved draft edit). */
export function loadRevisionConfirm(revisionNumber: number, dirty: boolean): ConfirmCopy {
  return {
    title: `Load revision ${revisionNumber} into the draft?`,
    message: `Replaces the document and the feature program in the editor with revision ${revisionNumber}.`,
    details: [
      dirty
        ? 'Your unsaved edits are replaced too (undo brings them back).'
        : 'The editor’s current content is replaced (undo brings it back).',
      'Nothing is saved until you press Save; revision ' +
        revisionNumber +
        ' itself never changes.',
    ],
    confirmLabel: `Load revision ${revisionNumber}`,
    variant: 'primary',
  };
}

/** Dropping a kept copy (this browser only, permanent). */
export function dropCopyConfirm(note: string): ConfirmCopy {
  return {
    title: 'Drop this kept copy?',
    message: `Deletes the copy “${note}” from this browser.`,
    details: ['The saved draft and every revision stay as they are.', 'Cannot be undone.'],
    confirmLabel: 'Drop the copy',
    variant: 'destructive',
  };
}

/** Spending the study family's holdout: irreversible for every study of the family. */
export function spendHoldoutConfirm(
  candidate: string,
  window: { symbol: string; timeframe: string; from: string; to: string },
  runId: number,
): ConfirmCopy {
  return {
    title: 'Spend the holdout?',
    message: `Evaluates ${candidate} (from development run #${runId}) once on ${window.symbol} ${window.timeframe} ${window.from} → ${window.to}.`,
    details: [
      'What changes: the holdout window is reserved for good for this study AND every study of its family (forks included), even if the evaluation fails or disappoints.',
      'What changes: a final evaluation run is queued (it fits the candidate and its control on the windows before the holdout).',
      'What does not change: the development runs, trials, releases and bindings.',
      'Cannot be undone. A new confirmatory claim needs a genuinely unused window (a later revision with a new holdout).',
    ],
    confirmLabel: `Spend holdout and evaluate ${candidate}`,
    variant: 'destructive',
    word: 'SPEND',
  };
}

/** A release transition or rollback (`POST releases/{id}/transition` / `…/rollback`), in the words the tab used. */
export function releaseActionConfirm(
  r: { id: number; pineUsage: string; predecessorReleaseId: number | null },
  action: 'Shadow' | 'Paper' | 'Released' | 'Withdrawn' | 'Rollback',
): ConfirmCopy {
  switch (action) {
    case 'Shadow':
      return {
        title: `Start shadow for #${r.id}?`,
        message: `#${r.id} scores every newly closed bar from now on and records its decisions (realised labels fill in once the horizon has passed).`,
        details: [
          'It places no orders, and no paper or live session reads it.',
          'This scoring is the evidence the move to Paper is gated on.',
          'Withdraw it to stop.',
        ],
        confirmLabel: `Start shadow for #${r.id}`,
        variant: 'primary',
        reason: { label: 'Reason (optional)', required: false },
        testId: 'rs-confirm-shadow',
      };
    case 'Paper':
      return {
        title: `Move #${r.id} to paper?`,
        message: `Paper sessions of every strategy calling ${r.pineUsage} read #${r.id}.`,
        details: [
          'Live sessions still read only a Released bundle.',
          'The engine refuses it until enough shadow decisions and coverage are recorded.',
        ],
        confirmLabel: `Move #${r.id} to paper`,
        variant: 'primary',
        reason: { label: 'Reason (optional)', required: false },
      };
    case 'Released':
      return {
        title: `Release #${r.id}?`,
        message: `#${r.id} becomes the bundle that paper AND live sessions of every strategy calling ${r.pineUsage} read.`,
        details: [
          'Any release of this trial already Released is superseded (and becomes the rollback target).',
          'The strategy itself still needs its own approval and activation — a release never activates a strategy.',
          'Undo: Roll back restores the predecessor.',
        ],
        confirmLabel: `Release #${r.id}`,
        variant: 'primary',
        ack: 'I understand live sessions of strategies calling this alias will read this release.',
        reason: { label: 'Reason (recorded in the release history)', required: true },
      };
    case 'Withdrawn':
      return {
        title: `Withdraw #${r.id}?`,
        message: `Withdrawing #${r.id} ends it for good: no session reads it afterwards and it records no more scores.`,
        details: [
          'Cannot be undone: a withdrawn release never comes back (build a new release from the trial instead).',
          'The trial, its run and the study are not changed.',
        ],
        confirmLabel: `Withdraw #${r.id}`,
        variant: 'destructive',
        word: 'WITHDRAW',
        reason: { label: 'Reason (required, recorded in the release history)', required: true },
      };
    case 'Rollback':
      return {
        title: `Roll back #${r.id}?`,
        message: r.predecessorReleaseId
          ? `Rolling back #${r.id} restores its predecessor (#${r.predecessorReleaseId}).`
          : `Rolling back #${r.id}: it has no predecessor, so the trial is left with no released bundle and required bindings abstain.`,
        details: ['Sessions read the restored bundle from their next decision.'],
        confirmLabel: `Roll back #${r.id}`,
        variant: 'destructive',
        reason: { label: 'Reason (required)', required: true },
      };
  }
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
      'Stop it from the study’s Notebooks tab (or the Research Studio list) when you are done.',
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
