import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import type { ReservationStatus } from './reservation-api.service';
import { RuntimeConfigService } from './runtime-config.service';

export interface RestaurantMembership {
  restaurantId: string;
  name: string;
  timeZone: string;
  role: 'owner' | 'admin' | 'staff';
}

export interface AdminReservation {
  id: string;
  status: ReservationStatus;
  revision: number;
  startsAt: string;
  endsAt: string;
  partySize: number;
  guestName: string | null;
  guestPhone: string | null;
  tables: string[];
  tableIds: string[];
}

export interface AdminRestaurantTable {
  id: string;
  name: string;
  minCapacity: number;
  standardCapacity: number;
  maxCapacity: number;
}

export interface AdminFloorPlanTable {
  id?: string;
  name: string;
  shape: 'rectangular' | 'square' | 'round';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  minCapacity: number;
  standardCapacity: number;
  maxCapacity: number;
  combinable: boolean;
  onlineBookable: boolean;
  active: boolean;
}

export interface AdminFloorPlanArea {
  id?: string;
  name: string;
  onlineBookable: boolean;
  tables: AdminFloorPlanTable[];
}

export interface AdminFloorPlan {
  version: string;
  areas: AdminFloorPlanArea[];
}

export interface AdminAvailabilityException {
  id: string;
  date: string;
  closed: boolean;
  opensAt?: string;
  closesAt?: string;
  reason: string;
}

export interface EditableTenantContent {
  revision: number;
  status: 'draft' | 'published' | 'archived';
  clientData: Record<string, unknown>;
  allergens: unknown[];
  menuIndex: Record<string, unknown>;
  menuCategories: Record<string, unknown>;
}

export interface TenantMembershipRecord {
  userId: string;
  role: 'owner' | 'admin' | 'staff';
}

export interface AdminReservationPage {
  restaurantId: string;
  date: string;
  reservations: AdminReservation[];
  hasMore: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class AdminApiService {
  constructor(
    private readonly http: HttpClient,
    private readonly runtimeConfig: RuntimeConfigService,
  ) {}

  getRestaurants(accessToken: string): Observable<{
    restaurants: RestaurantMembership[];
  }> {
    return this.http.get<{ restaurants: RestaurantMembership[] }>(
      `${this.runtimeConfig.apiV1BaseUrl}/me/restaurants`,
      { headers: this.authorization(accessToken) },
    );
  }

  getReservations(
    restaurantId: string,
    date: string,
    accessToken: string,
    status?: ReservationStatus | '',
    offset = 0,
  ): Observable<AdminReservationPage> {
    let params = new HttpParams()
      .set('date', date)
      .set('limit', 25)
      .set('offset', offset);
    if (status) {
      params = params.set('status', status);
    }
    return this.http.get<AdminReservationPage>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/reservations`,
      {
        headers: this.authorization(accessToken),
        params,
      },
    );
  }

  getTables(
    restaurantId: string,
    accessToken: string,
  ): Observable<{ tables: AdminRestaurantTable[] }> {
    return this.http.get<{ tables: AdminRestaurantTable[] }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/tables`,
      { headers: this.authorization(accessToken) },
    );
  }

  getFloorPlan(restaurantId: string, accessToken: string): Observable<AdminFloorPlan> {
    return this.http.get<AdminFloorPlan>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/floor-plan`,
      { headers: this.authorization(accessToken) },
    );
  }

  saveFloorPlan(restaurantId: string, plan: AdminFloorPlan, accessToken: string): Observable<AdminFloorPlan> {
    return this.http.put<AdminFloorPlan>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/floor-plan`,
      plan,
      { headers: this.authorization(accessToken) },
    );
  }

  createReservation(
    restaurantId: string,
    request: {
      startsAt: string;
      endsAt: string;
      partySize: number;
      tableIds: string[];
      guest: { name: string; phone: string; email?: string };
      reason: string;
    },
    accessToken: string,
    idempotencyKey: string,
  ): Observable<{ id: string; status: ReservationStatus }> {
    return this.http.post<{ id: string; status: ReservationStatus }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/reservations`,
      request,
      {
        headers: this.authorization(accessToken).set('Idempotency-Key', idempotencyKey),
      },
    );
  }

  updateReservation(
    reservationId: string,
    revision: number,
    request: {
      status?: ReservationStatus;
      partySize?: number;
      tableIds?: string[];
      reason: string;
    },
    accessToken: string,
  ): Observable<{ id: string; status: ReservationStatus; revision: number }> {
    return this.http.patch<{ id: string; status: ReservationStatus; revision: number }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/reservations/${encodeURIComponent(reservationId)}`,
      request,
      {
        headers: this.authorization(accessToken).set('If-Match', `"${revision}"`),
      },
    );
  }

  getAvailabilityExceptions(
    restaurantId: string,
    date: string,
    accessToken: string,
  ): Observable<{ exceptions: AdminAvailabilityException[] }> {
    const params = new HttpParams().set('from', date).set('to', date);
    return this.http.get<{ exceptions: AdminAvailabilityException[] }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/availability-exceptions`,
      { headers: this.authorization(accessToken), params },
    );
  }

  upsertAvailabilityException(
    restaurantId: string,
    request: {
      date: string;
      closed: boolean;
      opensAt?: string;
      closesAt?: string;
      reason: string;
    },
    accessToken: string,
  ): Observable<{ id: string }> {
    return this.http.put<{ id: string }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/availability-exceptions`,
      request,
      { headers: this.authorization(accessToken) },
    );
  }

  deleteAvailabilityException(
    restaurantId: string,
    exceptionId: string,
    accessToken: string,
  ): Observable<void> {
    return this.http.delete<void>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/availability-exceptions/${encodeURIComponent(exceptionId)}`,
      { headers: this.authorization(accessToken) },
    );
  }

  getEditableContent(
    restaurantId: string,
    accessToken: string,
  ): Observable<EditableTenantContent> {
    return this.http.get<EditableTenantContent>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/content`,
      { headers: this.authorization(accessToken) },
    );
  }

  saveEditableContent(
    restaurantId: string,
    content: Omit<EditableTenantContent, 'revision' | 'status'>,
    accessToken: string,
  ): Observable<{ revision: number }> {
    return this.http.put<{ revision: number }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/content`,
      content,
      { headers: this.authorization(accessToken) },
    );
  }

  publishEditableContent(
    restaurantId: string,
    revision: number,
    accessToken: string,
  ): Observable<{ revision: number }> {
    return this.http.post<{ revision: number }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/content/publish`,
      { revision },
      { headers: this.authorization(accessToken) },
    );
  }

  getMemberships(
    restaurantId: string,
    accessToken: string,
  ): Observable<{ memberships: TenantMembershipRecord[] }> {
    return this.http.get<{ memberships: TenantMembershipRecord[] }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/memberships`,
      { headers: this.authorization(accessToken) },
    );
  }

  upsertMembership(
    restaurantId: string,
    membership: TenantMembershipRecord & { reason: string },
    accessToken: string,
  ): Observable<{ status: string }> {
    return this.http.put<{ status: string }>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/memberships`,
      membership,
      { headers: this.authorization(accessToken) },
    );
  }

  removeMembership(
    restaurantId: string,
    userId: string,
    reason: string,
    accessToken: string,
  ): Observable<void> {
    return this.http.delete<void>(
      `${this.runtimeConfig.apiV1BaseUrl}/admin/restaurants/${encodeURIComponent(restaurantId)}/memberships/${encodeURIComponent(userId)}`,
      {
        headers: this.authorization(accessToken),
        body: { reason },
      },
    );
  }

  private authorization(accessToken: string): HttpHeaders {
    return new HttpHeaders().set('Authorization', `Bearer ${accessToken}`);
  }
}
