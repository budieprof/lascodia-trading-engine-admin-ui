import { Component, NO_ERRORS_SCHEMA } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PageContextService } from '@core/assistant/page-context.service';
import type { EAInstanceDto } from '@core/api/api.types';
import { AuditTrailService } from '@core/services/audit-trail.service';
import { EAAdminService } from '@core/services/ea-admin.service';
import { EAInstancesService } from '@core/services/ea-instances.service';
import { RelativeTimePipe } from '@shared/pipes/relative-time.pipe';
import { EaReadOnlyFactsComponent, EaReadOnlyNoteComponent } from '../../ea-write-access';
import {
  EA_OPERATOR,
  EA_READ_ONLY,
  buttons,
  facts,
  ok,
  readOnlyNote,
  renderEa,
} from '../../testing/ea-access.testing';
import { EaDetailPageComponent } from './ea-detail-page.component';

const NOW = new Date().toISOString();

const EA: EAInstanceDto = {
  id: 7,
  instanceId: 'ea-7',
  tradingAccountId: 3,
  symbols: 'EURUSD',
  chartSymbol: 'EURUSD',
  chartTimeframe: 'H1',
  isCoordinator: true,
  status: 'Active',
  lastHeartbeat: NOW,
  eaVersion: '8.47.320',
  registeredAt: '2026-12-01T00:00:00Z',
  deregisteredAt: null,
} as EAInstanceDto;

const DETAIL = {
  id: 7,
  instanceId: 'ea-7',
  lastHeartbeat: NOW,
  lastStateUpdatedAt: NOW,
  account: null,
  state: {
    safetyStopCategory: 'NONE',
    killSwitchActive: false,
    dailyProfitTargetAbs: 50,
    dailyProfitTargetPct: 0,
    dailyProfitTargetHit: false,
  },
};

/**
 * Gaps round 2: the page opens on `ea.read`. Its own controls — Refresh symbol specs, trading on/off, fill mode,
 * spread pad, breakeven exit, daily profit target — need `access.operator`. The child panels have their own specs;
 * here they are unknown elements (NO_ERRORS_SCHEMA) so only the page's own cards render.
 */
describe('EaDetailPageComponent — the page cards for ea.read vs access.operator', () => {
  afterEach(() => TestBed.resetTestingModule());

  const render = (permissions: readonly string[]) => {
    const forceSafetyStop = vi.fn();
    return renderEa(EaDetailPageComponent, {
      permissions,
      providers: [
        {
          provide: EAInstancesService,
          useValue: { list: () => ok([EA]), refreshSymbolSpecs: vi.fn() },
        },
        {
          provide: EAAdminService,
          useValue: {
            listFleet: () => ok([]),
            getDetail: () => ok(DETAIL),
            getFillMode: () => ok({ fillMode: 'Limit' }),
            getSpreadPad: () =>
              ok({
                enabled: true,
                multiplier: 2.5,
                engineWideMultiplier: 1,
                multiplierIsOverridden: true,
              }),
            getBreakevenExit: () =>
              ok({
                instanceId: 'ea-7',
                tradingAccountId: 3,
                salvageEnabled: false,
                salvageMaeTriggerR: 0.5,
                salvageToleranceR: 0.05,
                trailToBeEnabled: true,
                trailToBeMfeTriggerR: 1,
              }),
            forceSafetyStop,
            clearSafetyStop: vi.fn(),
          },
        },
        { provide: AuditTrailService, useValue: { create: () => of(null) } },
        { provide: PageContextService, useValue: { publish: () => undefined } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ id: '7' })), snapshot: { data: {} } },
        },
      ],
      before: () =>
        TestBed.overrideComponent(EaDetailPageComponent, {
          set: {
            imports: [
              DatePipe,
              DecimalPipe,
              FormsModule,
              RelativeTimePipe,
              EaReadOnlyFactsComponent,
              EaReadOnlyNoteComponent,
            ],
            schemas: [NO_ERRORS_SCHEMA],
            // An override recompiles from the decorator: the styleUrl goes too (specs never assert CSS).
            styleUrl: undefined,
            styleUrls: undefined,
            styles: [],
          } as Component,
        }),
    }).then((r) => ({ ...r, forceSafetyStop }));
  };

  it('shows an ea.read viewer every setting as a value, with no control and a read-only line per card', async () => {
    const { host } = await render(EA_READ_ONLY);
    expect(host.textContent).toContain('ea-7');
    expect(buttons(host, /Refresh symbol specs|Disable trading|Enable trading/)).toHaveLength(0);
    expect(host.querySelector('.tc-pill')?.textContent).toContain('Enabled');

    expect(facts(host, 'fill-mode')).toEqual({ 'Fill mode': 'Limit' });
    expect(facts(host, 'spread-pad')).toEqual({
      'Spread pad': 'On',
      'Floor multiplier (this account)': '2.5 ×',
    });
    expect(facts(host, 'breakeven')).toEqual({
      'Salvage exit': 'Off',
      'MAE trigger': '0.5 R',
      Tolerance: '0.05 R',
      'Trail to breakeven': 'On',
      'MFE trigger': '1 R',
    });
    expect(facts(host, 'daily-profit-target')).toEqual({
      'Target ($)': '50',
      'Target (% equity)': '—',
      Status: 'Armed',
    });

    for (const id of [
      'trading-control',
      'fill-mode',
      'spread-pad',
      'breakeven',
      'daily-profit-target',
    ]) {
      expect(readOnlyNote(host, id)?.textContent, id).toContain('needs');
    }
    const cards = host.querySelector('.ea-cards-grid') as HTMLElement;
    expect(cards.querySelectorAll('input, select, textarea')).toHaveLength(0);
    expect(cards.querySelectorAll('.fm-toggle, .dpt-inputs, .be-section')).toHaveLength(0);
    expect(buttons(cards, /Save|Revert|Disable/)).toHaveLength(0);
  });

  it('keeps every control for an operator', async () => {
    const { host } = await render(EA_OPERATOR);
    expect(buttons(host, /Refresh symbol specs/)).toHaveLength(1);
    expect(buttons(host, /Disable trading/)).toHaveLength(1);
    const cards = host.querySelector('.ea-cards-grid') as HTMLElement;
    expect(cards.querySelectorAll('.fm-toggle')).toHaveLength(2);
    expect(cards.querySelector('.dpt-inputs')).not.toBeNull();
    expect(cards.querySelectorAll('.be-section').length).toBe(2);
    for (const id of [
      'trading-control',
      'fill-mode',
      'spread-pad',
      'breakeven',
      'daily-profit-target',
    ]) {
      expect(readOnlyNote(host, id), id).toBeNull();
    }
    expect(host.querySelectorAll('[data-testid^="ea-ro-facts"]')).toHaveLength(0);
  });
});
