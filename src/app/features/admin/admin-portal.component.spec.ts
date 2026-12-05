import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { HttpErrorResponse } from '@angular/common/http';
import { of, Subject, throwError } from 'rxjs';
import type { Session } from '@supabase/supabase-js';

import { AdminApiService, type EditableTenantContent } from '../../core/services/admin-api.service';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { AdminPortalComponent } from './admin-portal.component';

describe('AdminPortalComponent', () => {
  const session: Session = {
    access_token: 'test-token', refresh_token: 'test-refresh',
    expires_in: 3600, token_type: 'bearer',
    user: {
      id: 'test-user', aud: 'authenticated', created_at: '2026-01-01T00:00:00Z',
      app_metadata: {}, user_metadata: {},
    },
  };
  const content: EditableTenantContent = {
    revision: 1, status: 'published', clientData: { name: 'Test' },
    allergens: [], menuIndex: {}, menuCategories: {},
  };

  async function editorFixture(getEditableContent: AdminApiService['getEditableContent']) {
    await TestBed.configureTestingModule({
      imports: [AdminPortalComponent],
      providers: [
        { provide: AdminAuthService, useValue: { isConfigured: true, getSession: async () => null } },
        { provide: AdminApiService, useValue: {
          getEditableContent,
          getMemberships: () => of({ memberships: [] }),
          getReservations: () => of({ reservations: [], hasMore: false }),
          getTables: () => of({ tables: [] }),
          getAvailabilityExceptions: () => of({ exceptions: [] }),
          getFloorPlan: () => of({ version: 'a'.repeat(64), areas: [] }),
        } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(AdminPortalComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.session = session;
    fixture.componentInstance.restaurants = ['tenant-a', 'tenant-b'].map((restaurantId) => ({
      restaurantId, name: restaurantId, timeZone: 'Europe/Rome', role: 'owner',
    }));
    return fixture;
  }

  it('keeps table selection in table order when checkboxes are toggled', async () => {
    const fixture = await editorFixture(() => of(content));
    const component = fixture.componentInstance;
    component.tables = [{ id: 't1' }, { id: 't2' }, { id: 't3' }] as typeof component.tables;

    expect(component.toggleTable(['t3'], 't1', true)).toEqual(['t1', 't3']);
    expect(component.toggleTable(['t1', 't3'], 't1', false)).toEqual(['t3']);
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = true;
    const event = new Event('change');
    input.dispatchEvent(event);
    expect(component.isChecked(event)).toBe(true);
    expect(component.isChecked(new Event('change'))).toBe(false);
  });

  it('shows the floor plan editor only to owner or admin', async () => {
    const fixture = await editorFixture(() => of(content));
    const component = fixture.componentInstance;
    component.selectedRestaurantId = 'tenant-a';
    component.restaurants[0].role = 'staff';
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-floor-plan-editor')).toBeNull();
    component.restaurants = component.restaurants.map((item) =>
      item.restaurantId === 'tenant-a' ? { ...item, role: 'admin' } : item);
    expect(component.session).toBeTruthy();
    expect(component.canManageSelectedRestaurant).toBe(true);
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('app-floor-plan-editor')).not.toBeNull();
  });

  it('does not replace the selected tenant editor with a late response from another restaurant', async () => {
    const pending = new Subject<EditableTenantContent>();
    const getContent = vi.fn<AdminApiService['getEditableContent']>()
      .mockImplementation((id) => id === 'tenant-a'
        ? pending.asObservable()
        : of({ ...content, revision: 2 }));
    const fixture = await editorFixture(getContent);
    const component = fixture.componentInstance;
    component.selectedRestaurantId = 'tenant-a';
    const firstSelection = component.selectRestaurant();
    await vi.waitFor(() => expect(getContent).toHaveBeenCalledWith('tenant-a', 'test-token'));
    component.selectedRestaurantId = 'tenant-b';
    await component.selectRestaurant();
    pending.next(content);
    pending.complete();
    await firstSelection;

    expect(component.selectedRestaurantId).toBe('tenant-b');
    expect(component.editableContent?.revision).toBe(2);
    expect(component.tenantQrUrl).toContain('/r/tenant-b');
  });

  it('surfaces editor load failures and recovers when the restaurant is retried', async () => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const getContent = vi.fn<AdminApiService['getEditableContent']>()
        .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 503 })))
        .mockReturnValue(of(content));
      const fixture = await editorFixture(getContent);
      const component = fixture.componentInstance;
      component.selectedRestaurantId = 'tenant-a';
      await component.selectRestaurant();
      expect(component.tenantEditorErrorMessage).toContain('Non è stato possibile caricare');
      expect(component.editableContent).toBeNull();
      await component.selectRestaurant();
      expect(component.tenantEditorErrorMessage).toBe('');
      expect(component.editableContent).toEqual(content);
    } finally {
      logError.mockRestore();
    }
  });

  it('offers sign-in without public account registration', async () => {
    const getSession = vi.fn().mockResolvedValue(null);
    await TestBed.configureTestingModule({
      imports: [AdminPortalComponent],
      providers: [
        {
          provide: AdminAuthService,
          useValue: {
            isConfigured: true,
            getSession,
          },
        },
        { provide: AdminApiService, useValue: {} },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AdminPortalComponent);
    fixture.detectChanges();
    await getSession.mock.results[0]?.value;
    await vi.waitFor(() => expect(fixture.componentInstance.isLoading).toBe(false));
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Accedi');
    expect(text).not.toContain('Registrati');
    expect(fixture.nativeElement.querySelector('input[type="password"]'))
      .not.toBeNull();
  });

  it('explains when backoffice authentication is not configured', async () => {
    await TestBed.configureTestingModule({
      imports: [AdminPortalComponent],
      providers: [
        {
          provide: AdminAuthService,
          useValue: { isConfigured: false },
        },
        { provide: AdminApiService, useValue: {} },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AdminPortalComponent);
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('SUPABASE_URL');
    expect(text).toContain('SUPABASE_PUBLISHABLE_KEY');
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });
});
