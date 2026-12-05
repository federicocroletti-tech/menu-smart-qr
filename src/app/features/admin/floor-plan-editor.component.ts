import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import {
  AdminApiService,
  type AdminFloorPlan,
  type AdminFloorPlanArea,
} from '../../core/services/admin-api.service';

@Component({
  selector: 'app-floor-plan-editor',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './floor-plan-editor.component.html',
  styleUrl: './floor-plan-editor.component.scss',
})
export class FloorPlanEditorComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) restaurantId = '';
  @Input({ required: true }) accessToken = '';
  @Output() saved = new EventEmitter<void>();

  plan: AdminFloorPlan | null = null;
  loading = false;
  saving = false;
  error = '';
  success = '';
  private sequence = 0;

  constructor(private readonly api: AdminApiService, private readonly changeDetector: ChangeDetectorRef) {}

  ngOnChanges(): void {
    void this.load();
  }

  ngOnDestroy(): void {
    this.sequence += 1;
  }

  async load(): Promise<void> {
    const sequence = ++this.sequence;
    this.plan = null;
    this.error = '';
    this.success = '';
    this.saving = false;
    if (!this.restaurantId || !this.accessToken) {
      this.loading = false;
      return;
    }
    this.loading = true;
    try {
      const plan = await firstValueFrom(this.api.getFloorPlan(this.restaurantId, this.accessToken));
      if (sequence === this.sequence) this.plan = plan;
    } catch (error: unknown) {
      if (sequence === this.sequence) this.error = this.message(error, 'Caricamento non riuscito.');
    } finally {
      if (sequence === this.sequence) {
        this.loading = false;
        this.changeDetector.markForCheck();
      }
    }
  }

  addArea(): void {
    if (!this.plan || this.plan.areas.length >= 100) return;
    const names = new Set(this.plan.areas.map((area) => area.name));
    let number = this.plan.areas.length + 1;
    while (names.has(`Area ${number}`)) number += 1;
    this.plan.areas.push({ name: `Area ${number}`, onlineBookable: true, tables: [] });
  }

  addTable(area: AdminFloorPlanArea): void {
    if (!this.plan || area.tables.length >= 200 ||
        this.plan.areas.reduce((count, item) => count + item.tables.length, 0) >= 500) return;
    const names = new Set(area.tables.map((table) => table.name));
    let number = area.tables.length + 1;
    while (names.has(`Tavolo ${number}`)) number += 1;
    area.tables.push({
      name: `Tavolo ${number}`, shape: 'square', x: 0.1, y: 0.1, width: 0.2, height: 0.2,
      rotation: 0, minCapacity: 1, standardCapacity: 2, maxCapacity: 4,
      combinable: false, onlineBookable: true, active: true,
    });
  }

  removeNewArea(index: number): void {
    if (this.plan && !this.plan.areas[index]?.id) this.plan.areas.splice(index, 1);
  }

  removeNewTable(area: AdminFloorPlanArea, index: number): void {
    if (!area.tables[index]?.id) area.tables.splice(index, 1);
  }

  async save(): Promise<void> {
    if (!this.plan || this.saving || this.loading) return;
    const validationError = this.validate(this.plan);
    if (validationError) {
      this.error = validationError;
      this.success = '';
      return;
    }
    const sequence = this.sequence;
    this.saving = true;
    this.error = '';
    this.success = '';
    try {
      const saved = await firstValueFrom(this.api.saveFloorPlan(this.restaurantId, this.plan, this.accessToken));
      if (sequence !== this.sequence) return;
      this.plan = saved;
      this.success = 'Planimetria salvata.';
      this.saved.emit();
    } catch (error: unknown) {
      if (sequence === this.sequence) this.error = this.message(error, 'Salvataggio non riuscito.');
    } finally {
      if (sequence === this.sequence) {
        this.saving = false;
        this.changeDetector.markForCheck();
      }
    }
  }

  private validate(plan: AdminFloorPlan): string {
    const areaNames = new Set<string>();
    for (const area of plan.areas) {
      const name = area.name?.trim();
      if (!name || name.length > 100 || areaNames.has(name)) {
        return 'Inserisci nomi area non vuoti e univoci (massimo 100 caratteri).';
      }
      areaNames.add(name);
      const tableNames = new Set<string>();
      for (const table of area.tables) {
        const tableName = table.name?.trim();
        if (!tableName || tableName.length > 100 || tableNames.has(tableName)) {
          return 'Inserisci nomi tavolo non vuoti e univoci in ogni area.';
        }
        tableNames.add(tableName);
        const coordinates = [table.x, table.y, table.width, table.height];
        if (coordinates.some((value) => typeof value !== 'number' || !Number.isFinite(value) ||
          value < 0 || value > 1 || Math.abs(value * 100000 - Math.round(value * 100000)) >= 1e-7) ||
          table.width <= 0 || table.height <= 0 ||
          Math.round(table.x * 100000) + Math.round(table.width * 100000) > 100000 ||
          Math.round(table.y * 100000) + Math.round(table.height * 100000) > 100000 ||
          !Number.isInteger(table.rotation) || table.rotation < 0 || table.rotation > 359) {
          return 'Geometria non valida: usa valori tra 0 e 1, dimensioni positive e rotazione 0–359; il tavolo deve rientrare nell’area.';
        }
        if (![table.minCapacity, table.standardCapacity, table.maxCapacity].every(
          (value) => Number.isInteger(value) && value >= 1 && value <= 100,
        ) || table.minCapacity > table.standardCapacity || table.standardCapacity > table.maxCapacity) {
          return 'Coperti non validi: usa interi 1–100 con minimo ≤ standard ≤ massimo.';
        }
      }
    }
    return '';
  }

  private message(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401) return 'Sessione scaduta. Accedi di nuovo.';
      if (error.status === 404 || error.status === 403) return 'Non hai accesso alla planimetria di questo ristorante.';
      if (error.status === 409) return 'Planimetria modificata o nome già in uso. Ricarica e verifica prima di salvare.';
      if (error.status === 400) return 'Planimetria non valida. Controlla nomi, coperti e geometrie.';
    }
    return fallback;
  }
}
