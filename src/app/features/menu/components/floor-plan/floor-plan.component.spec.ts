import { TestBed } from '@angular/core/testing';

import type { FloorPlan } from '../../../../core/services/reservation-api.service';
import { FloorPlanComponent } from './floor-plan.component';

describe('FloorPlanComponent', () => {
  const floorPlan: FloorPlan = {
    areas: [{ id: 'a', name: 'Sala' }],
    tables: [
      { id: 't1', name: 'T1', areaId: 'a', shape: 'square', x: 0.1, y: 0.1, width: 0.2, height: 0.2, rotation: 0, minCapacity: 1, maxCapacity: 2, tableSetId: 's1' },
      { id: 't2', name: 'T2', areaId: 'a', shape: 'round', x: 0.5, y: 0.1, width: 0.2, height: 0.2, rotation: 45, minCapacity: 1, maxCapacity: 4, tableSetId: null },
    ],
  };

  function create() {
    const fixture = TestBed.createComponent(FloorPlanComponent);
    fixture.componentRef.setInput('floorPlan', floorPlan);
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
});
