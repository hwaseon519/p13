import { api } from './client';
import type * as T from './types';

export const authApi = {
  login: (email: string, password: string) => api<unknown>('/auth/login', { method: 'POST', body: { email, password }, noRefresh: true }),
  signup: (b: T.SignupRequest) => api<unknown>('/auth/signup', { method: 'POST', body: b, noRefresh: true }),
  logout: () => api('/auth/logout', { method: 'POST', noRefresh: true }),
  me: () => api<unknown>('/me', { noRefresh: false }),
};

export const regionApi = {
  list: () => api<T.Region[]>('/regions'),
  availability: (code: string, includeNearby = false, signal?: AbortSignal) =>
    api<T.RegionAvailability>(`/regions/${encodeURIComponent(code)}/availability`, { query: { includeNearby }, signal }),
};

export const courseApi = {
  list: (status?: T.CourseStatus) => api<T.CourseSummary[]>('/courses', { query: { status } }),
  create: (b: T.CourseRequest) => api<T.CourseSummary>('/courses', { method: 'POST', body: b }),
  get: (code: string, signal?: AbortSignal) => api<T.Course>(`/courses/${encodeURIComponent(code)}`, { signal }),
  retry: (code: string) => api(`/courses/${encodeURIComponent(code)}/retry`, { method: 'POST' }),
  confirm: (code: string) => api<T.Course>(`/courses/${encodeURIComponent(code)}/confirm`, { method: 'POST' }),
  complete: (code: string) => api<T.Course>(`/courses/${encodeURIComponent(code)}/complete`, { method: 'POST' }),
};

export const notificationApi = {
  list: () => api<T.AppNotification[]>('/notifications'),
  read: (id: number | 'all') => api(`/notifications/${id}/read`, { method: 'POST' }),
};

export const dashboardApi = {
  overview: () => api<T.DashboardOverview>('/dashboard/overview'),
  me: () => api<T.DashboardMe>('/dashboard/me'),
};

export const adminApi = {
  accounts: (q: { role?: string; status?: string; q?: string }) => api<T.AccountRow[] | { items: T.AccountRow[] }>('/admin/accounts', { query: q }),
  createAccount: (b: T.AccountCreate) => api<T.AccountRow & { temporaryPassword?: string }>('/admin/accounts', { method: 'POST', body: b }),
  patchAccount: (id: number, b: T.AccountPatch) => api<T.AccountRow>(`/admin/accounts/${id}`, { method: 'PATCH', body: b }),
  rbac: () => api<{ roles: T.RbacRole[] }>('/admin/rbac'),
  places: (q: string) => api<T.PlaceOption[]>('/admin/places', { query: { q } }),
  organizations: () => api<T.OrganizationOption[]>('/admin/organizations'),
};

const enc = encodeURIComponent;

export const modifyApi = {
  alternatives: (code: string, spotId: number, q: { q?: string; includeNearby?: boolean; category?: string }) =>
    api<T.AlternativesResult>(`/courses/${enc(code)}/spots/${spotId}/alternatives`, { query: q }),
  preview: (code: string, spotId: number, b: T.ChangeBody) => api<T.Comparison>(`/courses/${enc(code)}/spots/${spotId}/change-preview`, { method: 'POST', body: b }),
  change: (code: string, spotId: number, b: T.ChangeBody) => api<T.Course>(`/courses/${enc(code)}/spots/${spotId}/change`, { method: 'POST', body: b }),
  regenerate: (code: string, b: T.CourseRequest & { cancelReservation?: boolean }) => api<T.Course>(`/courses/${enc(code)}/regenerate`, { method: 'POST', body: b }),
  versions: (code: string) => api<T.CourseSummary[]>(`/courses/${enc(code)}/versions`),
};

export const reservationApi = {
  options: (code: string, spotId: number, partySize?: number) => api<T.BookingOptions>(`/courses/${enc(code)}/spots/${spotId}/booking-options`, { query: { partySize } }),
  create: (code: string, spotId: number, b: { reservedTime: string; partySize: number; joinWaitlist?: boolean }) =>
    api<T.Reservation>(`/courses/${enc(code)}/spots/${spotId}/reservations`, { method: 'POST', body: b }),
  cancel: (id: number) => api(`/reservations/${id}`, { method: 'DELETE' }),
};

export const disruptionApi = {
  list: (code: string) => api<T.Disruption[]>(`/courses/${enc(code)}/disruptions`),
  report: (code: string, b: { spotId: number; problemType: T.ProblemType; detail?: string }) => api<T.Disruption>(`/courses/${enc(code)}/disruptions`, { method: 'POST', body: b }),
  decide: (id: number, b: { decision: 'approved' | 'rejected' | 'skipped' | 'freetime'; cancelReservation?: boolean }) =>
    api<T.Course>(`/disruptions/${id}/decision`, { method: 'POST', body: b }),
};

export const reviewApi = {
  form: (code: string) => api<T.ReviewForm>(`/courses/${enc(code)}/review`),
  submit: (code: string, b: T.ReviewSubmission) => api<T.ReviewResult>(`/courses/${enc(code)}/review`, { method: 'POST', body: b }),
};

export const partnerApi = {
  list: () => api<T.PlaceView[]>('/partner/places'),
  get: (id: number) => api<T.PlaceView>(`/partner/places/${id}`),
  update: (id: number, b: T.PlaceUpdate) => api<T.PlaceUpdateResult>(`/partner/places/${id}`, { method: 'PATCH', body: b }),
  logs: (id: number) => api<T.ChangeLog[]>(`/partner/places/${id}/change-logs`),
};

export const govApi = {
  list: () => api<T.PlaceView[]>('/gov/places'),
  register: (b: T.GovPlaceInput) => api<T.PlaceView>('/gov/places', { method: 'POST', body: b }),
};

export const moderationApi = {
  reviews: () => api<T.HeldReview[]>('/admin/moderation/reviews'),
  decideReview: (id: number, b: { decision: T.ModerationDecision; note?: string }) => api(`/admin/moderation/reviews/${id}/decision`, { method: 'POST', body: b }),
  prices: () => api<T.PriceChange[]>('/admin/moderation/price-changes'),
  decidePrice: (id: number, b: { decision: T.ModerationDecision; note?: string }) => api(`/admin/moderation/price-changes/${id}/decision`, { method: 'POST', body: b }),
};

export const accountApi = {
  setConsents: (items: { type: T.ConsentType; agreed: boolean }[]) => api<unknown>('/me/consents', { method: 'PUT', body: items }),
  withdraw: (b: { password: string; confirmCancelReservationIds?: number[] }) => api('/me', { method: 'DELETE', body: b }),
  taste: (answers: T.TasteAnswer[]) => api('/me/taste-diagnosis', { method: 'POST', body: { answers } }),
};
