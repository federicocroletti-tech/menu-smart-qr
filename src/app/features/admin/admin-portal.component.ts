import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import type { Session } from '@supabase/supabase-js';
import QRCode from 'qrcode';

import {
  AdminApiService,
  type AdminAvailabilityException,
  type AdminReservation,
  type AdminRestaurantTable,
  type RestaurantMembership,
  type EditableTenantContent,
  type TenantMembershipRecord,
} from '../../core/services/admin-api.service';
import type { ReservationStatus } from '../../core/services/reservation-api.service';
import { AdminAuthService } from '../../core/services/admin-auth.service';
import { FloorPlanEditorComponent } from './floor-plan-editor.component';

interface ReservationEdit {
  status: ReservationStatus;
  partySize: number;
  tableIds: string[];
  reason: string;
}

@Component({
  selector: 'app-admin-portal',
  standalone: true,
  imports: [CommonModule, FormsModule, FloorPlanEditorComponent],
  templateUrl: './admin-portal.component.html',
  styleUrl: './admin-portal.component.scss',
})
export class AdminPortalComponent implements OnInit {
  session: Session | null = null;
  email = '';
  password = '';
  restaurants: RestaurantMembership[] = [];
  selectedRestaurantId = '';
  date = this.today();
  statusFilter: ReservationStatus | '' = '';
  offset = 0;
  hasMore = false;
  reservations: AdminReservation[] = [];
  tables: AdminRestaurantTable[] = [];
  exceptions: AdminAvailabilityException[] = [];
  editableContent: EditableTenantContent | null = null;
  editableContentJson = '';
  memberships: TenantMembershipRecord[] = [];
  membershipEdit = {
    userId: '',
    role: 'staff' as 'owner' | 'admin' | 'staff',
    reason: '',
  };
  reservationEdits: Record<string, ReservationEdit> = {};
  manualReservation = {
    name: '',
    phone: '',
    email: '',
    partySize: 2,
    startsAt: '18:00',
    endsAt: '20:00',
    tableIds: [] as string[],
    reason: '',
  };
  availabilityException = {
    closed: true,
    opensAt: '09:00',
    closesAt: '17:00',
    reason: '',
  };
  tenantQrUrl = '';
  tenantQrDataUrl = '';
  isLoading = false;
  isSigningIn = false;
  isSaving = false;
  errorMessage = '';
  tenantEditorErrorMessage = '';
  tenantQrErrorMessage = '';
  successMessage = '';
  readonly isAuthConfigured: boolean;
  private loadSequence = 0;
  private tenantEditorSequence = 0;

  constructor(
    private readonly auth: AdminAuthService,
    private readonly adminApi: AdminApiService,
    private readonly changeDetector: ChangeDetectorRef,
  ) {
    this.isAuthConfigured = auth.isConfigured;
  }

  ngOnInit(): void {
    if (!this.isAuthConfigured) {
      return;
    }
    void this.restoreSession();
  }

  async signIn(): Promise<void> {
    if (this.isSigningIn || !this.email.trim() || !this.password) {
      return;
    }

    this.isSigningIn = true;
    this.errorMessage = '';
    try {
      this.session = await this.auth.signIn(this.email.trim(), this.password);
      this.password = '';
      await this.loadRestaurants();
    } catch (error: unknown) {
      console.error('Backoffice sign-in failed:', error);
      this.errorMessage = 'Accesso non riuscito. Verifica le credenziali e riprova.';
    } finally {
      this.isSigningIn = false;
      this.changeDetector.markForCheck();
    }
  }

  async signOut(): Promise<void> {
    this.loadSequence += 1;
    this.tenantEditorSequence += 1;
    this.errorMessage = '';
    try {
      await this.auth.signOut();
      this.session = null;
      this.restaurants = [];
      this.selectedRestaurantId = '';
      this.reservations = [];
      this.tables = [];
      this.exceptions = [];
      this.reservationEdits = {};
      this.editableContent = null;
      this.editableContentJson = '';
      this.memberships = [];
      this.tenantQrUrl = '';
      this.tenantQrDataUrl = '';
      this.successMessage = '';
      this.tenantEditorErrorMessage = '';
      this.tenantQrErrorMessage = '';
      this.hasMore = false;
      this.isLoading = false;
    } catch (error: unknown) {
      console.error('Backoffice sign-out failed:', error);
      this.errorMessage = 'Non è stato possibile uscire. Riprova.';
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  async selectRestaurant(): Promise<void> {
    this.loadSequence += 1;
    this.tenantEditorSequence += 1;
    const restaurantId = this.selectedRestaurantId;
    this.successMessage = '';
    this.reservations = [];
    this.tables = [];
    this.exceptions = [];
    this.reservationEdits = {};
    this.editableContent = null;
    this.editableContentJson = '';
    this.memberships = [];
    this.offset = 0;
    this.manualReservation.tableIds = [];
    await this.generateTenantQr();
    if (restaurantId !== this.selectedRestaurantId) {
      return;
    }
    await this.loadTenantEditor();
    if (restaurantId !== this.selectedRestaurantId) {
      return;
    }
    await this.loadReservations();
  }

  async refreshReservations(): Promise<void> {
    this.offset = 0;
    await this.loadReservations();
  }

  async refreshFloorPlanTables(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId) return;
    const restaurantId = this.selectedRestaurantId;
    const token = this.session.access_token;
    try {
      const result = await firstValueFrom(this.adminApi.getTables(restaurantId, token));
      if (restaurantId === this.selectedRestaurantId && this.session?.access_token === token) {
        this.tables = result.tables;
      }
    } catch (error: unknown) {
      if (restaurantId === this.selectedRestaurantId && this.session?.access_token === token) {
        this.errorMessage = this.apiErrorMessage(error, 'Non è stato possibile aggiornare i tavoli.');
      }
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  async previousPage(): Promise<void> {
    this.offset = Math.max(0, this.offset - 25);
    await this.loadReservations();
  }

  async nextPage(): Promise<void> {
    if (!this.hasMore) {
      return;
    }
    this.offset += 25;
    await this.loadReservations();
  }

  get canManageSelectedRestaurant(): boolean {
    const role = this.restaurants.find(
      (restaurant) => restaurant.restaurantId === this.selectedRestaurantId,
    )?.role;
    return role === 'owner' || role === 'admin';
  }

  get selectedRestaurantTimeZone(): string | undefined {
    return this.restaurants.find(
      (restaurant) => restaurant.restaurantId === this.selectedRestaurantId,
    )?.timeZone;
  }

  availableTransitions(status: ReservationStatus): ReservationStatus[] {
    if (status === 'confirmed') {
      return ['seated', 'cancelled_by_restaurant', 'no_show'];
    }
    if (status === 'seated') {
      return ['completed'];
    }
    return [];
  }

  hasReservationChanges(reservation: AdminReservation): boolean {
    const edit = this.reservationEdits[reservation.id];
    return Boolean(
      edit &&
        (
          edit.status !== reservation.status ||
          edit.partySize !== reservation.partySize ||
          !this.sameTableIds(edit.tableIds, reservation.tableIds)
        ),
    );
  }

  /** Returns a new selection with the table toggled, ordered like the table list. */
  isChecked(event: Event): boolean {
    return event.target instanceof HTMLInputElement && event.target.checked;
  }

  toggleTable(tableIds: readonly string[], tableId: string, selected: boolean): string[] {
    const selection = new Set(tableIds);
    if (selected) {
      selection.add(tableId);
    } else {
      selection.delete(tableId);
    }
    const knownIds = this.tables.map((table) => table.id);
    return [
      ...knownIds.filter((id) => selection.has(id)),
      ...[...selection].filter((id) => !knownIds.includes(id)),
    ];
  }

  private sameTableIds(first: readonly string[], second: readonly string[]): boolean {
    return [...first].sort().join(',') === [...second].sort().join(',');
  }

  async createManualReservation(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    this.errorMessage = '';
    this.successMessage = '';
    this.isSaving = true;
    try {
      await firstValueFrom(this.adminApi.createReservation(
        this.selectedRestaurantId,
        {
          startsAt: this.localDateTimeToIso(
            this.date,
            this.manualReservation.startsAt,
            this.selectedRestaurantTimeZone,
          ),
          endsAt: this.localDateTimeToIso(
            this.manualReservation.startsAt < this.manualReservation.endsAt
              ? this.date
              : this.nextDate(this.date),
            this.manualReservation.endsAt,
            this.selectedRestaurantTimeZone,
          ),
          partySize: this.manualReservation.partySize,
          tableIds: this.manualReservation.tableIds,
          guest: {
            name: this.manualReservation.name.trim(),
            phone: this.manualReservation.phone.trim(),
            ...(this.manualReservation.email.trim()
              ? { email: this.manualReservation.email.trim() }
              : {}),
          },
          reason: this.manualReservation.reason.trim(),
        },
        this.session.access_token,
        crypto.randomUUID(),
      ));
      this.successMessage = 'Prenotazione inserita.';
      this.manualReservation.name = '';
      this.manualReservation.phone = '';
      this.manualReservation.email = '';
      this.manualReservation.reason = '';
      await this.loadReservations();
    } catch (error: unknown) {
      console.error('Failed to create staff reservation:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile inserire la prenotazione. Verifica tavolo e capienza.',
      );
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async saveReservation(reservation: AdminReservation): Promise<void> {
    if (!this.session || this.isSaving) {
      return;
    }
    const edit = this.reservationEdits[reservation.id];
    if (!edit) {
      return;
    }
    this.errorMessage = '';
    this.successMessage = '';
    this.isSaving = true;
    try {
      await firstValueFrom(this.adminApi.updateReservation(
        reservation.id,
        reservation.revision,
        {
          ...(edit.status !== reservation.status ? { status: edit.status } : {}),
          ...(edit.partySize !== reservation.partySize
            ? { partySize: edit.partySize }
            : {}),
          ...(!this.sameTableIds(edit.tableIds, reservation.tableIds)
            ? { tableIds: edit.tableIds }
            : {}),
          reason: edit.reason.trim(),
        },
        this.session.access_token,
      ));
      this.successMessage = 'Prenotazione aggiornata.';
      await this.loadReservations();
    } catch (error: unknown) {
      console.error('Failed to update staff reservation:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile aggiornare la prenotazione. Potrebbe essere stata modificata da un altro operatore.',
      );
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async saveAvailabilityException(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    this.errorMessage = '';
    this.successMessage = '';
    this.isSaving = true;
    try {
      await firstValueFrom(this.adminApi.upsertAvailabilityException(
        this.selectedRestaurantId,
        {
          date: this.date,
          closed: this.availabilityException.closed,
          ...(!this.availabilityException.closed
            ? {
                opensAt: this.availabilityException.opensAt,
                closesAt: this.availabilityException.closesAt,
              }
            : {}),
          reason: this.availabilityException.reason.trim(),
        },
        this.session.access_token,
      ));
      this.availabilityException.reason = '';
      this.successMessage = 'Eccezione salvata.';
      await this.loadReservations();
    } catch (error: unknown) {
      console.error('Failed to save availability exception:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile salvare l’eccezione.',
      );
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async deleteAvailabilityException(exceptionId: string): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    this.errorMessage = '';
    this.successMessage = '';
    this.isSaving = true;
    try {
      await firstValueFrom(this.adminApi.deleteAvailabilityException(
        this.selectedRestaurantId,
        exceptionId,
        this.session.access_token,
      ));
      this.successMessage = 'Eccezione rimossa.';
      await this.loadReservations();
    } catch (error: unknown) {
      console.error('Failed to delete availability exception:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile rimuovere l’eccezione.',
      );
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async saveTenantContent(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    let parsed: Omit<EditableTenantContent, 'revision' | 'status'>;
    try {
      parsed = JSON.parse(this.editableContentJson) as Omit<EditableTenantContent, 'revision' | 'status'>;
    } catch {
      this.errorMessage = 'Il contenuto non è JSON valido.';
      return;
    }
    this.isSaving = true;
    this.errorMessage = '';
    this.successMessage = '';
    try {
      const result = await firstValueFrom(this.adminApi.saveEditableContent(
        this.selectedRestaurantId,
        parsed,
        this.session.access_token,
      ));
      this.successMessage = `Bozza contenuto salvata (revisione ${result.revision}).`;
      await this.loadTenantEditor();
    } catch (error: unknown) {
      this.errorMessage = this.apiErrorMessage(error, 'Non è stato possibile salvare il contenuto.');
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async publishTenantContent(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || !this.editableContent || this.isSaving) {
      return;
    }
    this.isSaving = true;
    this.errorMessage = '';
    this.successMessage = '';
    try {
      await firstValueFrom(this.adminApi.publishEditableContent(
        this.selectedRestaurantId,
        this.editableContent.revision,
        this.session.access_token,
      ));
      this.successMessage = 'Contenuto pubblicato.';
      await this.loadTenantEditor();
    } catch (error: unknown) {
      this.errorMessage = this.apiErrorMessage(error, 'Non è stato possibile pubblicare il contenuto.');
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async saveMembership(): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    this.isSaving = true;
    this.errorMessage = '';
    this.successMessage = '';
    try {
      await firstValueFrom(this.adminApi.upsertMembership(
        this.selectedRestaurantId,
        { ...this.membershipEdit },
        this.session.access_token,
      ));
      this.successMessage = 'Membership aggiornata.';
      this.membershipEdit.userId = '';
      this.membershipEdit.reason = '';
      await this.loadTenantEditor();
    } catch (error: unknown) {
      this.errorMessage = this.apiErrorMessage(error, 'Non è stato possibile aggiornare la membership.');
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  async removeMembership(userId: string): Promise<void> {
    if (!this.session || !this.selectedRestaurantId || this.isSaving) {
      return;
    }
    this.isSaving = true;
    this.errorMessage = '';
    this.successMessage = '';
    try {
      await firstValueFrom(this.adminApi.removeMembership(
        this.selectedRestaurantId,
        userId,
        'Membership rimossa dal backoffice',
        this.session.access_token,
      ));
      this.successMessage = 'Membership rimossa.';
      await this.loadTenantEditor();
    } catch (error: unknown) {
      this.errorMessage = this.apiErrorMessage(error, 'Non è stato possibile rimuovere la membership.');
    } finally {
      this.isSaving = false;
      this.changeDetector.markForCheck();
    }
  }

  reservationStatus(status: AdminReservation['status']): string {
    const labels: Record<AdminReservation['status'], string> = {
      draft: 'Bozza',
      holding: 'In attesa',
      awaiting_guarantee: 'In attesa di garanzia',
      confirmed: 'Confermata',
      seated: 'Al tavolo',
      completed: 'Completata',
      cancelled_by_guest: 'Annullata dal cliente',
      cancelled_by_restaurant: 'Annullata dal locale',
      no_show: 'Non presentato',
      expired: 'Scaduta',
    };
    return labels[status];
  }

  private async restoreSession(): Promise<void> {
    this.isLoading = true;
    try {
      this.session = await this.auth.getSession();
      if (this.session) {
        await this.loadRestaurants();
      }
    } catch (error: unknown) {
      console.error('Backoffice session restore failed:', error);
      this.errorMessage = 'Non è stato possibile ripristinare la sessione.';
    } finally {
      this.isLoading = false;
      this.changeDetector.markForCheck();
    }
  }

  private async generateTenantQr(): Promise<void> {
    const restaurantId = this.selectedRestaurantId;
    const sequence = this.loadSequence;
    this.tenantQrDataUrl = '';
    this.tenantQrErrorMessage = '';
    if (!this.selectedRestaurantId) {
      this.tenantQrUrl = '';
      this.tenantQrDataUrl = '';
      return;
    }
    const origin =
      window.location.protocol === 'http:' ||
      window.location.protocol === 'https:' ||
      window.location.protocol === 'capacitor:'
        ? window.location.protocol === 'capacitor:' ? '' : window.location.origin
        : '';
    this.tenantQrUrl = origin
      ? `${origin}/r/${encodeURIComponent(this.selectedRestaurantId)}`
      : `/r/${encodeURIComponent(this.selectedRestaurantId)}`;
    try {
      const dataUrl = await QRCode.toDataURL(this.tenantQrUrl, {
        width: 256,
        margin: 2,
        errorCorrectionLevel: 'M',
      });
      if (restaurantId === this.selectedRestaurantId && sequence === this.loadSequence) {
        this.tenantQrDataUrl = dataUrl;
      }
    } catch (error: unknown) {
      if (restaurantId === this.selectedRestaurantId && sequence === this.loadSequence) {
        console.error('Failed to generate tenant QR:', error);
        this.tenantQrErrorMessage = 'Non è stato possibile generare il QR del ristorante.';
      }
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  private async loadTenantEditor(): Promise<void> {
    const sequence = ++this.tenantEditorSequence;
    this.editableContent = null;
    this.editableContentJson = '';
    this.memberships = [];
    this.tenantEditorErrorMessage = '';
    if (!this.session || !this.selectedRestaurantId) {
      return;
    }
    if (!this.canManageSelectedRestaurant) {
      return;
    }
    const restaurantId = this.selectedRestaurantId;
    try {
      const [content, memberships] = await Promise.all([
        firstValueFrom(this.adminApi.getEditableContent(
          this.selectedRestaurantId,
          this.session.access_token,
        )),
        firstValueFrom(this.adminApi.getMemberships(
          this.selectedRestaurantId,
          this.session.access_token,
        )),
      ]);
      if (sequence !== this.tenantEditorSequence || restaurantId !== this.selectedRestaurantId || !this.session) {
        return;
      }
      this.editableContent = content;
      this.editableContentJson = JSON.stringify({
        clientData: content.clientData,
        allergens: content.allergens,
        menuIndex: content.menuIndex,
        menuCategories: content.menuCategories,
      }, null, 2);
      this.memberships = memberships.memberships;
    } catch (error: unknown) {
      if (sequence !== this.tenantEditorSequence || restaurantId !== this.selectedRestaurantId || !this.session) {
        return;
      }
      console.error('Failed to load tenant editor:', error);
      this.tenantEditorErrorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile caricare i contenuti e gli operatori. Riprova.',
      );
    } finally {
      this.changeDetector.markForCheck();
    }
  }

  private async loadRestaurants(): Promise<void> {
    if (!this.session) {
      return;
    }

    const sequence = ++this.loadSequence;
    this.isLoading = true;
    this.errorMessage = '';
    try {
      const response = await firstValueFrom(
        this.adminApi.getRestaurants(this.session.access_token),
      );
      if (sequence !== this.loadSequence) {
        return;
      }
      this.restaurants = response.restaurants;
      this.selectedRestaurantId = this.restaurants[0]?.restaurantId ?? '';
      if (this.selectedRestaurantId) {
        await this.generateTenantQr();
        await this.loadTenantEditor();
        await this.loadReservations();
      } else {
        this.reservations = [];
        this.tables = [];
        this.exceptions = [];
      }
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      console.error('Failed to load restaurant memberships:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile caricare i ristoranti associati all’account.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading = false;
      }
      this.changeDetector.markForCheck();
    }
  }

  private async loadReservations(): Promise<void> {
    const sequence = ++this.loadSequence;
    this.reservations = [];
    this.tables = [];
    this.exceptions = [];
    this.hasMore = false;
    if (!this.session || !this.selectedRestaurantId || !this.date) {
      return;
    }

    const restaurantId = this.selectedRestaurantId;
    const date = this.date;
    this.isLoading = true;
    this.errorMessage = '';
    try {
      const response = await firstValueFrom(
        this.adminApi.getReservations(
          restaurantId,
          date,
          this.session.access_token,
          this.statusFilter,
          this.offset,
        ),
      );
      if (sequence !== this.loadSequence) {
        return;
      }
      this.reservations = response.reservations;
      this.hasMore = response.hasMore;
      this.reservationEdits = Object.fromEntries(
        response.reservations.map((reservation) => [
          reservation.id,
          {
            status: reservation.status,
            partySize: reservation.partySize,
            tableIds: [...reservation.tableIds],
            reason: '',
          },
        ]),
      );
      const [tableResult, exceptionResult] = await Promise.all([
        firstValueFrom(this.adminApi.getTables(
          restaurantId,
          this.session.access_token,
        )),
        firstValueFrom(this.adminApi.getAvailabilityExceptions(
          restaurantId,
          date,
          this.session.access_token,
        )),
      ]);
      if (sequence !== this.loadSequence) {
        return;
      }
      this.tables = tableResult.tables;
      this.exceptions = exceptionResult.exceptions;
    } catch (error: unknown) {
      if (sequence !== this.loadSequence) {
        return;
      }
      console.error('Failed to load restaurant reservations:', error);
      this.errorMessage = this.apiErrorMessage(
        error,
        'Non è stato possibile caricare le prenotazioni.',
      );
    } finally {
      if (sequence === this.loadSequence) {
        this.isLoading = false;
      }
      this.changeDetector.markForCheck();
    }
  }

  private apiErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof HttpErrorResponse && error.status === 401) {
      this.session = null;
      return 'Sessione scaduta. Accedi di nuovo.';
    }
    if (error instanceof HttpErrorResponse && error.status === 404) {
      return 'Non hai accesso a questo ristorante oppure non esiste.';
    }
    if (error instanceof HttpErrorResponse && error.status === 403) {
      return 'Il tuo ruolo non è autorizzato a modificare questi dati.';
    }
    return fallback;
  }

  private localDateTimeToIso(date: string, time: string, timeZone?: string): string {
    const [year, month, day] = date.split('-').map(Number);
    const [hour, minute] = time.split(':').map(Number);
    if (!year || !month || !day || hour === undefined || minute === undefined) {
      throw new Error('Invalid restaurant date or time');
    }

    const target = Date.UTC(year, month - 1, day, hour, minute);
    const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    let timestamp = target;
    let observed = '';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = Object.fromEntries(
        formatter.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]),
      );
      observed = `${parts['year']}-${parts['month']}-${parts['day']}T${parts['hour']}:${parts['minute']}`;
      const represented = Date.UTC(
        Number(parts['year']),
        Number(parts['month']) - 1,
        Number(parts['day']),
        Number(parts['hour']),
        Number(parts['minute']),
      );
      const difference = target - represented;
      if (difference === 0) {
        return new Date(timestamp).toISOString();
      }
      timestamp += difference;
    }
    throw new Error(`Local time does not exist in ${zone}: ${date}T${time} (${observed})`);
  }

  private nextDate(date: string): string {
    const next = new Date(`${date}T00:00:00`);
    next.setDate(next.getDate() + 1);
    return [
      next.getFullYear(),
      String(next.getMonth() + 1).padStart(2, '0'),
      String(next.getDate()).padStart(2, '0'),
    ].join('-');
  }

  private today(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 10);
  }
}
