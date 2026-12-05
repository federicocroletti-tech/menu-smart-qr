import { Component, EventEmitter, Input, Output } from '@angular/core';

import type { FloorPlan, FloorPlanTable } from '../../../../core/services/reservation-api.service';
import { TranslationService } from '../../../../core/services/translation.service';

const VIEW_SIZE = 100;

@Component({
  selector: 'app-floor-plan',
  standalone: true,
  templateUrl: './floor-plan.component.html',
  styleUrl: './floor-plan.component.scss',
})
export class FloorPlanComponent {
  @Input({ required: true }) floorPlan!: FloorPlan;
  @Input() selectedTableSetId = '';
  @Output() tableSetSelected = new EventEmitter<string>();

  readonly viewSize = VIEW_SIZE;

  constructor(readonly translationService: TranslationService) {}

  isSelectable(table: FloorPlanTable): boolean {
    return table.tableSetId !== null;
  }

  isSelected(table: FloorPlanTable): boolean {
    return table.tableSetId !== null && table.tableSetId === this.selectedTableSetId;
  }

  tablesOf(areaId: string): FloorPlanTable[] {
    return this.floorPlan.tables.filter((table) => table.areaId === areaId);
  }

  transform(table: FloorPlanTable): string {
    const centerX = (table.x + table.width / 2) * VIEW_SIZE;
    const centerY = (table.y + table.height / 2) * VIEW_SIZE;
    return `rotate(${table.rotation} ${centerX} ${centerY})`;
  }

  ariaLabel(table: FloorPlanTable): string {
    const state = this.translationService.translate(
      this.isSelected(table)
        ? 'floorTableSelected'
        : this.isSelectable(table)
          ? 'floorTableAvailable'
          : 'floorTableUnavailable',
    );
    return `${table.name}, ${table.minCapacity}–${table.maxCapacity} ${this.translationService.translate('seats')}, ${state}`;
  }

  select(table: FloorPlanTable): void {
    if (table.tableSetId) {
      this.tableSetSelected.emit(table.tableSetId);
    }
  }

  onKeydown(event: KeyboardEvent, table: FloorPlanTable): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.select(table);
    }
  }
}
