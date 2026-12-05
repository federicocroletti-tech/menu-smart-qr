import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';

import { AdminApiService, type AdminFloorPlan } from '../../core/services/admin-api.service';
import { FloorPlanEditorComponent } from './floor-plan-editor.component';

describe('FloorPlanEditorComponent', () => {
  const plan: AdminFloorPlan = {
    version: 'a'.repeat(64),
    areas: [{
      id: 'existing-area', name: 'Sala', onlineBookable: true, tables: [{
        id: 'existing-table', name: 'A1', shape: 'square',
        x: 0.1, y: 0.1, width: 0.2, height: 0.2, rotation: 0,
        minCapacity: 1, standardCapacity: 2, maxCapacity: 4,
        combinable: false, onlineBookable: true, active: true,
      }],
    }],
  };

  async function setup(api: Partial<AdminApiService>) {
    await TestBed.configureTestingModule({
      imports: [FloorPlanEditorComponent],
      providers: [{ provide: AdminApiService, useValue: api }],
    }).compileComponents();
    const fixture = TestBed.createComponent(FloorPlanEditorComponent);
    fixture.componentRef.setInput('restaurantId', 'one');
    fixture.componentRef.setInput('accessToken', 'token');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('adds areas and tables, validates edits, and saves without deleting persisted records', async () => {
    const save = vi.fn((_id: string, value: AdminFloorPlan) => of(structuredClone(value)));
    const fixture = await setup({ getFloorPlan: () => of(structuredClone(plan)), saveFloorPlan: save });
    const component = fixture.componentInstance;
    component.removeNewArea(0);
    component.removeNewTable(component.plan!.areas[0], 0);
    expect(component.plan!.areas[0].tables).toHaveLength(1);
    component.addArea();
    component.addTable(component.plan!.areas[1]);
    component.plan!.areas[1].tables[0].x = 0.9;
    await component.save();
    expect(save).not.toHaveBeenCalled();
    expect(component.error).toContain('Geometria');
    component.plan!.areas[1].tables[0].x = 0.3;
    component.plan!.areas[1].tables[0].maxCapacity = 1;
    await component.save();
    expect(component.error).toContain('Coperti');
    component.plan!.areas[1].tables[0].maxCapacity = 4;
    const saved = vi.fn();
    component.saved.subscribe(saved);
    await component.save();
    expect(save).toHaveBeenCalledWith('one', expect.objectContaining({ areas: expect.any(Array) }), 'token');
    expect(saved).toHaveBeenCalledOnce();
    expect(component.success).toContain('salvata');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Aggiungi tavolo');
    expect(fixture.nativeElement.querySelectorAll('.preview-table')).toHaveLength(2);
  });

  it('keeps unsaved changes on conflict and does not display stale tenant responses', async () => {
    const pending = new Subject<AdminFloorPlan>();
    const get = vi.fn((id: string) => id === 'one' ? pending.asObservable() : of(structuredClone(plan)));
    const fixture = await setup({ getFloorPlan: get, saveFloorPlan: () => throwError(() => new HttpErrorResponse({ status: 409 })) });
    fixture.componentRef.setInput('restaurantId', 'two');
    fixture.detectChanges();
    await fixture.whenStable();
    pending.next({ ...plan, version: 'b'.repeat(64) });
    pending.complete();
    expect(fixture.componentInstance.plan?.version).toBe(plan.version);
    fixture.componentInstance.plan!.areas[0].name = 'Modificata';
    await fixture.componentInstance.save();
    expect(fixture.componentInstance.error).toContain('Ricarica');
    expect(fixture.componentInstance.plan!.areas[0].name).toBe('Modificata');
  });
});
