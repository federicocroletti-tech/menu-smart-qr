import { TestBed } from '@angular/core/testing';

import type { AvailableTableSet, FloorPlan } from '../../../../core/services/reservation-api.service';
import { FloorPlanComponent } from './floor-plan.component';

describe('FloorPlanComponent', () => {
  const floorPlan: FloorPlan = {
    areas: [{ id: 'a', name: 'Sala' }],
    tables: [
      { id: 't1', name: 'T1', areaId: 'a', shape: 'square', x: 0.1, y: 0.1, width: 0.2, height: 0.2, rotation: 0, minCapacity: 1, maxCapacity: 2, tableSetId: 's1' },
      { id: 't2', name: 'T2', areaId: 'a', shape: 'round', x: 0.5, y: 0.1, width: 0.2, height: 0.2, rotation: 45, minCapacity: 1, maxCapacity: 4, tableSetId: null },
    ],
  };
  const single: AvailableTableSet = {
    id: 's1', tableIds: ['t1'], tableNames: ['T1'],
    minCapacity: 1, standardCapacity: 2, maxCapacity: 2,
  };

  function create() {
    const fixture = TestBed.createComponent(FloorPlanComponent);
    fixture.componentRef.setInput('floorPlan', floorPlan);
    fixture.componentRef.setInput('tableSets', [single]);
    fixture.detectChanges();
    return fixture;
  }

  it('lets only available tables be chosen and emits their table set', () => {
    const fixture = create();
    const emitted: string[] = [];
    fixture.componentInstance.tableSetSelected.subscribe((id) => emitted.push(id));
    const tables = (fixture.nativeElement as HTMLElement).querySelectorAll<SVGGElement>('.floor-plan-table');

    expect(tables[0].getAttribute('role')).toBe('button');
    expect(tables[1].getAttribute('role')).toBe('img');
    expect(tables[1].getAttribute('tabindex')).toBeNull();
    tables[1].dispatchEvent(new Event('click'));
    tables[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    expect(emitted).toEqual(['s1']);
  });

  it('marks the selected table and rotates around the table center', () => {
    const fixture = create();
    fixture.componentRef.setInput('selectedTableSetId', 's1');
    fixture.detectChanges();
    const [first, second] = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('.floor-plan-table'),
    );

    expect(first.getAttribute('aria-pressed')).toBe('true');
    expect(second.getAttribute('transform')).toBe('rotate(45 60 20)');
  });

  it('allows choosing a combination and highlights all its tables', () => {
    const fixture = create();
    fixture.componentRef.setInput('floorPlan', {
      ...floorPlan,
      tables: floorPlan.tables.map((table) => ({ ...table, status: 'available' })),
    });
    const combination: AvailableTableSet = {
      id: 'pair', tableIds: ['t1', 't2'], tableNames: ['T1', 'T2'],
      minCapacity: 2, standardCapacity: 4, maxCapacity: 6,
    };
    fixture.componentRef.setInput('tableSets', [single, combination]);
    fixture.detectChanges();
    const emitted: string[] = [];
    fixture.componentInstance.tableSetSelected.subscribe((id) => emitted.push(id));
    const element = fixture.nativeElement as HTMLElement;
    element.querySelector<SVGGElement>('.floor-plan-table')!.dispatchEvent(new Event('click'));
    fixture.detectChanges();
    const buttons = element.querySelectorAll<HTMLButtonElement>('.floor-plan-choices button');
    expect(buttons.length).toBe(2);
    buttons[1].click();
    expect(emitted).toEqual(['pair']);
    fixture.componentRef.setInput('selectedTableSetId', 'pair');
    fixture.detectChanges();
    const tables = element.querySelectorAll<SVGGElement>('.floor-plan-table');
    expect(tables[0].getAttribute('aria-pressed')).toBe('true');
    expect(tables[1].getAttribute('aria-pressed')).toBe('true');
  });

  it('shows statuses without allowing selection in preview mode', () => {
    const fixture = create();
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('floorPlan', {
      ...floorPlan,
      tables: [
        { ...floorPlan.tables[0], status: 'available' },
        { ...floorPlan.tables[1], status: 'occupied' },
      ],
    });
    fixture.detectChanges();
    const emitted: string[] = [];
    fixture.componentInstance.tableSetSelected.subscribe((id) => emitted.push(id));
    const tables = (fixture.nativeElement as HTMLElement).querySelectorAll<SVGGElement>('.floor-plan-table');
    expect(tables[0].getAttribute('role')).toBe('img');
    expect(tables[1].getAttribute('aria-label')).toContain('floorTableOccupied');
    expect(tables[1].getAttribute('data-status')).toBeNull();
    tables[0].dispatchEvent(new Event('click'));
    expect(emitted).toEqual([]);
    fixture.componentRef.setInput('demoDetails', true);
    fixture.detectChanges();
    expect(tables[1].getAttribute('data-status')).toBe('occupied');
  });
});
