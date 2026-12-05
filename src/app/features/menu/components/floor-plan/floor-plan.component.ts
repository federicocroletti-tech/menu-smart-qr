import { Component, EventEmitter, Input, Output } from '@angular/core';

import type { AvailableTableSet, FloorPlan, FloorPlanTable } from '../../../../core/services/reservation-api.service';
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
  @Input() tableSets: AvailableTableSet[] = [];
  @Input() selectedTableSetId = '';
  @Input() readOnly = false;
  @Input() demoDetails = false;
  @Output() tableSetSelected = new EventEmitter<string>();

  readonly viewSize = VIEW_SIZE;
  choiceTableId: string | null = null;

  constructor(readonly translationService: TranslationService) {}

  isSelectable(table: FloorPlanTable): boolean {
    return !this.readOnly && this.setsForTable(table).length > 0;
  }

  isAvailable(table: FloorPlanTable): boolean {
    return table.status ? table.status === 'available' : this.setsForTable(table).length > 0;
  }

  isSelected(table: FloorPlanTable): boolean {
    const selected = this.tableSets.find((set) => set.id === this.selectedTableSetId);
    return selected
      ? selected.tableIds.includes(table.id)
      : table.tableSetId !== null && table.tableSetId === this.selectedTableSetId;
  }

  tablesOf(areaId: string): FloorPlanTable[] {
    return this.floorPlan.tables.filter((table) => table.areaId === areaId);
  }

  transform(table: FloorPlanTable): string {
    const centerX = (table.x + table.width / 2) * VIEW_SIZE;
    const centerY = (table.y + table.height / 2) * VIEW_SIZE;
    return `rotate(${table.rotation} ${centerX} ${centerY})`;
  }

  labelSize(table: FloorPlanTable): number {
    return Math.max(0.6, Math.min(4.5, table.width * VIEW_SIZE / (Math.max(1, table.name.length) * 0.65), table.height * VIEW_SIZE * 0.24));
  }

  ariaLabel(table: FloorPlanTable): string {
    const state = this.translationService.translate(this.statusKey(table));
    return `${table.name}, ${table.minCapacity}–${table.maxCapacity} ${this.translationService.translate('seats')}, ${state}`;
  }

  statusKey(table: FloorPlanTable): string {
    if (this.isSelected(table)) return 'floorTableSelected';
    switch (table.status) {
      case 'available': return 'floorTableAvailable';
      case 'held': return 'floorTableHeld';
      case 'occupied': return 'floorTableOccupied';
      case 'blocked': return 'floorTableBlocked';
      case 'closed': return 'floorTableClosed';
      case 'not_bookable': return 'floorTableNotBookable';
      case 'unsuitable': return 'floorTableUnsuitable';
      default: return this.isAvailable(table) ? 'floorTableAvailable' : 'floorTableUnavailable';
    }
  }

  setsForTable(table: FloorPlanTable): AvailableTableSet[] {
    if (table.status && table.status !== 'available') return [];
    return this.tableSets.filter((set) => set.tableIds.includes(table.id));
  }

  get choices(): AvailableTableSet[] {
    return this.tableSets.filter((set) => this.choiceTableId && set.tableIds.includes(this.choiceTableId));
  }

  select(table: FloorPlanTable): void {
    if (this.readOnly) return;
    const sets = this.setsForTable(table);
    if (sets.length === 1) {
      this.chooseSet(sets[0].id);
    } else if (sets.length > 1) {
      this.choiceTableId = table.id;
    }
  }

  chooseSet(id: string): void {
    this.choiceTableId = null;
    this.tableSetSelected.emit(id);
  }

  onKeydown(event: KeyboardEvent, table: FloorPlanTable): void {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.select(table);
    }
  }
}
