import { signal } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { inspectorLinks } from './trade-inspector-links';
import { currentInspectorLink, guardInspectorLink } from './inspector-link-guard';
import { tradeInspectorSelection } from './trade-inspector-selection';
import { ACCOUNT_SUBJECT, fullEvidence, SIGNAL } from './trade-inspector.fixtures';
import { ok, unavailable } from './trade-inspector.types';
import type { InspectorRecord } from '../inspector/inspector-model';

function setup() {
  const markId = 'closed:broker:501:entry';
  const subject = { ...ACCOUNT_SUBJECT, markId };
  const permissions = ['orders.read', 'smx.read'];
  const scope = {
    context: 'org1/account17/live',
    permissions,
    run: null,
    records: new Map([[markId, { mark: { id: markId } } as InspectorRecord]]),
  };
  const read = signal(scope);
  const selection = tradeInspectorSelection(read);
  selection.subject.set(subject);
  const who = {
    bff: false,
    platformStaff: false,
    hasPermission: (k: string) => permissions.includes(k),
  };
  const evidence = signal(fullEvidence());
  const shown = inspectorLinks(subject, evidence(), who)[0];
  const anchor = document.createElement('a');
  anchor.href = shown.url!;
  const navigate = vi.fn((event: Event) => event.preventDefault());
  const events = ['click', 'auxclick', 'dragstart', 'contextmenu', 'keydown'];
  for (const name of events) anchor.addEventListener(name, navigate);
  const dispose = guardInspectorLink(anchor, () =>
    currentInspectorLink(shown, subject, selection.subject(), evidence(), who),
  );
  const activate = (name = 'click') => {
    const opts = { bubbles: true, cancelable: true };
    const event =
      name === 'keydown'
        ? new KeyboardEvent(name, { ...opts, key: 'Enter' })
        : new MouseEvent(name, { ...opts, ctrlKey: true, button: name === 'auxclick' ? 1 : 0 });
    anchor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  };
  return {
    activate,
    navigate,
    events,
    scope,
    read,
    selection,
    evidence,
    subject,
    permissions,
    anchor,
    dispose,
  };
}

describe('historical inspector link activation', () => {
  it('allows a current link through an identical poll and retires its URL on teardown', () => {
    const { activate, navigate, evidence, anchor, dispose } = setup();
    evidence.set(fullEvidence());
    activate();
    expect(navigate).toHaveBeenCalledOnce();
    dispose();
    expect(anchor.hasAttribute('href')).toBe(false);
  });

  it.each(['org1/account18/live', 'org2/account17/live', 'org1/account17/replay', 'access'])(
    'stops the rendered link before a router or native action after %s changes',
    (context) => {
      const { activate, navigate, events, scope, read } = setup();
      activate();
      expect(navigate).toHaveBeenCalledOnce();
      navigate.mockClear();
      read.set(
        context === 'access' ? { ...scope, permissions: ['orders.read'] } : { ...scope, context },
      );
      for (const event of events) activate(event);
      expect(navigate).not.toHaveBeenCalled();
      read.set(scope);
      activate();
      expect(navigate).not.toHaveBeenCalled();
    },
  );

  it('rechecks the route permission at activation without waiting for another paint', () => {
    const { permissions, navigate, activate } = setup();
    permissions.pop();
    activate();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('rejects a changed as-of instant, a hidden dossier and a different selection with identical IDs', () => {
    const { evidence, selection, navigate, activate, subject } = setup();
    evidence.set(fullEvidence({ signal: ok({ ...SIGNAL, generatedAt: '2026-10-08T10:00:01Z' }) }));
    activate();
    evidence.set(fullEvidence({ dossier: unavailable('hidden', 'hidden') }));
    activate();
    evidence.set(fullEvidence());
    selection.subject.set({ ...subject });
    activate();
    expect(navigate).not.toHaveBeenCalled();
  });
});
