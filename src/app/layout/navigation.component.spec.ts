import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { TenantBrandingService } from '@core/branding/tenant-branding.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ThemeService } from '@core/theme/theme.service';
import { BreadcrumbsComponent } from './breadcrumbs/breadcrumbs.component';
import { SidebarComponent } from './sidebar/sidebar.component';

describe('Layout navigation', () => {
  it('updates the sidebar and breadcrumb on navigation outside the sidebar', async () => {
    TestBed.configureTestingModule({
      imports: [SidebarComponent, BreadcrumbsComponent],
      providers: [
        provideRouter([
          { path: 'orders', data: { breadcrumb: 'Orders' }, children: [] },
          { path: 'positions', data: { breadcrumb: 'Positions' }, children: [] },
        ]),
        provideAuthWithPermissions('orders.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: '' } },
        { provide: ThemeService, useValue: { theme: signal('dark') } },
        {
          provide: TenantBrandingService,
          useValue: { logoUrl: signal(null), displayName: signal(null) },
        },
      ],
    });
    const router = TestBed.inject(Router);
    const sidebar = TestBed.createComponent(SidebarComponent);
    const crumbs = TestBed.createComponent(BreadcrumbsComponent);
    sidebar.autoDetectChanges();
    crumbs.autoDetectChanges();
    const current = (root: HTMLElement) =>
      root.querySelector('[aria-current="page"]')?.textContent?.trim();
    for (const page of ['Orders', 'Positions']) {
      await router.navigateByUrl('/' + page.toLowerCase());
      await sidebar.whenStable();
      expect(current(sidebar.nativeElement)).toBe(page);
      expect(current(crumbs.nativeElement)).toBe(page);
    }
  });
});
