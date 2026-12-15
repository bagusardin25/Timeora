import { clearAllChatHistory } from './chatHistory';
import { persistAuthTokens } from './session';
import { acceptLanguage } from './i18n/types';
import { getStoredLocale } from './i18n/storage';
import { readStoredPreferences } from './preferences';

/**
 * Prefer same-origin `/backend-api` (see app/backend-api/[...path]/route.ts).
 * Absolute NEXT_PUBLIC_API_URL is only for production deploys.
 * Never fall back to localhost:8000 — that hangs on many Windows browsers.
 */
function resolveApiBaseUrl(): string {
  const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (configured) return configured.replace(/\/+$/, '');
  return '/backend-api';
}

export const API_BASE_URL = resolveApiBaseUrl();
/** Visible in timeout errors / dashboard so we know the browser loaded this bundle. */
export const API_CLIENT_BUILD = 'timeora-api-v7-session';

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';
const SERVICE_UNAVAILABLE_MESSAGE = 'The server is unavailable right now. Please try again.';
const TIMEOUT_MESSAGE = 'The request timed out. Please try again.';
const NETWORK_MESSAGE = 'Network error. Check your connection and try again.';

/** Auth calls that must never trigger a token refresh (avoids refresh loops). */
const NO_REFRESH_ENDPOINTS = /^\/auth\/(login|register|refresh|forgot-password|reset-password)\b/;

/** Duck-type 401 checks (HMR can break `instanceof ApiError`). */
export function isUnauthorizedError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const status = (error as { status?: unknown }).status;
  if (status === 401) return true;
  const message = error instanceof Error ? error.message : '';
  return /invalid or expired token|session has expired|session expired/i.test(message);
}

/**
 * Only apply a client abort for absolute cross-origin APIs.
 * Same-origin `/backend-api` must not be aborted early — Windows + stale
 * localhost:8000 hang was previously reported as a generic 15s timeout.
 */
const DEFAULT_TIMEOUT_MS = API_BASE_URL.startsWith('http') ? 45_000 : 0;

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord {
  return typeof value === 'object' && value !== null
    ? value as JsonRecord
    : {};
}

function errorMessage(data: JsonRecord, defaultMessage: string): string {
  const detail = data.detail;
  if (typeof detail === 'string') return detail;
  // FastAPI validation errors: [{ loc, msg, type }, ...]
  if (Array.isArray(detail)) {
    const messages = detail
      .map((item) => (typeof item === 'object' && item !== null ? (item as JsonRecord).msg : null))
      .filter((msg): msg is string => typeof msg === 'string' && msg.length > 0);
    if (messages.length > 0) return messages.join('; ');
  }
  if (typeof detail === 'object' && detail !== null) {
    const message = (detail as JsonRecord).message;
    if (typeof message === 'string') return message;
  }
  return defaultMessage;
}

/**
 * The user's IANA timezone: the profile preference when set, else the
 * browser's. Sent as X-Timezone so the API computes "today"/"besok" in the
 * user's day rather than the server's UTC day.
 */
export function userTimezone(): string {
  try {
    const preferred = readStoredPreferences().timezone?.trim();
    if (preferred) return preferred;
  } catch {
    // Storage unavailable (private mode, SSR): fall through to the browser zone.
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Human-readable message from an API error body (string, FastAPI 422 list, or object). */
export function apiErrorDetail(data: unknown, fallback: string): string {
  return errorMessage(asRecord(data), fallback);
}

function normalizeAuthDetail(status: number, data: JsonRecord): JsonRecord {
  if (status !== 401) return data;
  const detail = data.detail;
  if (typeof detail === 'string' && /invalid or expired token|not authenticated|could not refresh/i.test(detail)) {
    return { ...data, detail: SESSION_EXPIRED_MESSAGE };
  }
  if (detail == null || detail === '') {
    return { ...data, detail: SESSION_EXPIRED_MESSAGE };
  }
  return data;
}

export class ApiError extends Error {
  public status: number;
  public data: JsonRecord;

  constructor(status: number, data: unknown, defaultMessage: string) {
    const normalizedData = normalizeAuthDetail(status, asRecord(data));
    super(errorMessage(normalizedData, status === 401 ? SESSION_EXPIRED_MESSAGE : defaultMessage));
    this.name = 'ApiError';
    this.status = status;
    this.data = normalizedData;
  }
}

type AuthTokenResponse = {
  access_token?: string;
  refresh_token?: string;
};

/**
 * Bumped whenever the session is cleared, so a refresh that was already in
 * flight cannot write tokens back after sign-out.
 */
let sessionEpoch = 0;

function clearSession(notify = true): void {
  sessionEpoch += 1;
  localStorage.removeItem('token');
  localStorage.removeItem('refresh_token');
  // Chat history can quote calendar details: it must not outlive the session.
  clearAllChatHistory();
  if (notify) window.dispatchEvent(new CustomEvent('timeora:auth-expired'));
}

async function responseData(response: Response): Promise<unknown> {
  if (response.status === 204) return null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return response.json().catch(() => ({}));
  }
  const text = await response.text().catch(() => '');
  return text ? { detail: text } : {};
}

function requestSignal(external?: AbortSignal | null): {
  signal?: AbortSignal;
  dispose: () => void;
  didTimeout: () => boolean;
} {
  // Same-origin `/backend-api` uses DEFAULT_TIMEOUT_MS=0 → no client abort at all.
  // This prevents false "request took too long" when the browser was on a stale
  // bundle that aborted localhost:8000 after 15s.
  if (DEFAULT_TIMEOUT_MS <= 0 && !external) {
    return { signal: undefined, dispose: () => undefined, didTimeout: () => false };
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId =
    DEFAULT_TIMEOUT_MS > 0
      ? window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, DEFAULT_TIMEOUT_MS)
      : null;
  const abortFromExternal = () => controller.abort(external?.reason);
  if (external?.aborted) {
    controller.abort(external.reason);
  } else {
    external?.addEventListener('abort', abortFromExternal, { once: true });
  }
  return {
    signal: controller.signal,
    didTimeout: () => timedOut,
    dispose: () => {
      if (timeoutId != null) window.clearTimeout(timeoutId);
      external?.removeEventListener('abort', abortFromExternal);
    },
  };
}

type RefreshOutcome = 'refreshed' | 'expired' | 'unavailable';

/**
 * Serialise refreshes across tabs too: two tabs presenting the same rotating
 * refresh token at once can trip Supabase's reuse detection and end both.
 */
async function withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
  if (locks?.request) {
    return locks.request('timeora-auth-refresh', work) as Promise<T>;
  }
  return work();
}

/** Single-flight refresh so parallel 401s don't rotate/invalidate one another. */
let refreshInFlight: Promise<RefreshOutcome> | null = null;

async function refreshAccessToken(): Promise<RefreshOutcome> {
  if (refreshInFlight) return refreshInFlight;

  const tokenAtStart = localStorage.getItem('refresh_token');
  const epoch = sessionEpoch;
  refreshInFlight = withRefreshLock(async (): Promise<RefreshOutcome> => {
    const refreshToken = localStorage.getItem('refresh_token');
    if (!refreshToken) {
      if (localStorage.getItem('token')) clearSession();
      return 'expired';
    }
    // Another tab rotated the tokens while we waited for the lock.
    if (tokenAtStart && refreshToken !== tokenAtStart) return 'refreshed';

    const timeout = requestSignal();
    try {
      const resp = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
        ...(timeout.signal ? { signal: timeout.signal } : {}),
      });
      // Only a definitive rejection ends the session. A 5xx, 429 or network
      // blip must not log out every user whose token expired during it.
      if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
        clearSession();
        return 'expired';
      }
      if (!resp.ok) return 'unavailable';
      const data = await resp.json() as AuthTokenResponse;
      if (!data.access_token) {
        clearSession();
        return 'expired';
      }
      if (epoch !== sessionEpoch) return 'expired'; // signed out meanwhile
      // Supabase may rotate refresh_token; persist the new pair when present.
      persistAuthTokens(data, { preserveRefreshToken: true });
      return 'refreshed';
    } catch {
      return 'unavailable';
    } finally {
      timeout.dispose();
    }
  }).finally(() => {
    refreshInFlight = null;
  });

  return refreshInFlight;
}

export async function fetchApi<T = unknown>(
  endpoint: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const token = localStorage.getItem('token');

  const headers = new Headers(options.headers);
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  // Avoid Content-Type on GET — reduces unnecessary CORS preflight on absolute APIs.
  if (!headers.has('Content-Type') && !isFormData && options.body != null) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!headers.has('Accept-Language')) {
    headers.set('Accept-Language', acceptLanguage(getStoredLocale()));
  }
  if (!headers.has('X-Timezone')) {
    headers.set('X-Timezone', userTimezone());
  }

  const url = `${API_BASE_URL}${endpoint}`;
  const timeout = requestSignal(options.signal);
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      ...(timeout.signal ? { signal: timeout.signal } : {}),
      cache: 'no-store',
    });
  } catch (error: unknown) {
    // Keep internals (URLs, ports) out of user-facing messages.
    console.debug(`[${API_CLIENT_BUILD}] request failed`, endpoint, error);
    if (timeout.didTimeout()) {
      throw new ApiError(408, { detail: TIMEOUT_MESSAGE }, TIMEOUT_MESSAGE);
    }
    throw new ApiError(0, { detail: NETWORK_MESSAGE }, NETWORK_MESSAGE);
  } finally {
    timeout.dispose();
  }

  const refreshable = !NO_REFRESH_ENDPOINTS.test(endpoint);
  if (response.status === 401 && retry && refreshable) {
    const outcome = await refreshAccessToken();
    if (outcome === 'refreshed') return fetchApi<T>(endpoint, options, false);
    if (outcome === 'unavailable') {
      // Tokens are kept: the user is still signed in once the server is back.
      throw new ApiError(503, { detail: SERVICE_UNAVAILABLE_MESSAGE }, SERVICE_UNAVAILABLE_MESSAGE);
    }
    // Session already cleared by refreshAccessToken.
    throw new ApiError(401, { detail: SESSION_EXPIRED_MESSAGE }, 'Session expired');
  }

  if (!response.ok) {
    if (response.status === 401 && refreshable) {
      if (localStorage.getItem('token') || localStorage.getItem('refresh_token')) {
        clearSession();
      }
      // Never surface raw backend JWT text after a failed retry.
      throw new ApiError(401, { detail: SESSION_EXPIRED_MESSAGE }, 'Session expired');
    }
    const errorData = await responseData(response);
    throw new ApiError(response.status, errorData, 'An error occurred while fetching data');
  }

  if (response.status === 204) {
    return null as T;
  }

  return responseData(response) as Promise<T>;
}

export type ParseResult = {
  intent?: string;
  title: string;
  date: string;
  start_time: string;
  duration_minutes: number;
  participants?: string;
  recurrence?: string | null;
  category?: string | null;
  source?: 'ai' | 'fallback';
  warnings?: string[];
};

export type AssistantResult = {
  intent: string;
  result: unknown;
  message: string;
  requires_confirmation?: boolean;
  executed?: boolean;
  clarification?: {
    type: string;
    prompt: string;
    choices: Array<{
      id: string;
      title: string;
      date?: string | null;
      start_time?: string | null;
    }>;
  } | null;
  events?: ApiEvent[];
  suggested_actions?: string[];
};

export type AssistantExecuteParams = {
  event_id?: string;
  action: 'cancel' | 'reschedule' | 'create' | 'update';
  new_date?: string;
  new_time?: string;
  event_data?: Record<string, unknown>;
};

export async function parseEventNL(text: string): Promise<ParseResult> {
  return fetchApi<ParseResult>('/parse', {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
}

export async function callAssistant(
  text: string,
  options?: { selected_event_id?: string; context_event_id?: string },
): Promise<AssistantResult> {
  return fetchApi<AssistantResult>('/assistant', {
    method: 'POST',
    body: JSON.stringify({ text, ...options }),
  });
}

export async function executeAssistant(params: AssistantExecuteParams): Promise<AssistantResult> {
  return fetchApi<AssistantResult>('/assistant', {
    method: 'POST',
    body: JSON.stringify({
      confirm: true,
      event_id: params.event_id,
      action: params.action,
      new_date: params.new_date,
      new_time: params.new_time,
      event_data: params.event_data,
    }),
  });
}

export type InsightAction = {
  type: 'block_focus_time' | 'spread_load';
  label: string;
  description: string;
};

export type WeeklyInsight = {
  hours_per_day: Record<string, number>;
  total_hours: number;
  deep_work_blocks: Array<{
    date: string;
    start: string;
    end: string;
    duration_minutes: number;
  }>;
  fragmentation_score: number;
  suggestion: string;
  actions?: InsightAction[];
};

export type InsightActionResult = {
  action_type: string;
  message: string;
  event?: {
    id: string;
    title: string;
    date: string;
    start_time: string;
    duration_minutes: number;
  };
};

export async function fetchWeeklyInsights(refDate?: string): Promise<WeeklyInsight> {
  const qs = refDate ? `?date=${refDate}` : '';
  return fetchApi<WeeklyInsight>(`/analytics/week${qs}`);
}

export async function applyBlockFocusTime(refDate?: string): Promise<InsightActionResult> {
  const qs = refDate ? `?date=${refDate}` : '';
  return fetchApi<InsightActionResult>(`/analytics/actions/block-focus${qs}`, { method: 'POST' });
}

export async function applySpreadLoad(refDate?: string): Promise<InsightActionResult> {
  const qs = refDate ? `?date=${refDate}` : '';
  return fetchApi<InsightActionResult>(`/analytics/actions/spread-load${qs}`, { method: 'POST' });
}

export type AvailabilityCell = {
  day: string;
  hour: number;
  score: number;
  date: string;
};

export type AvailabilitySlot = {
  day: string;
  start_hour: number;
  end_hour: number;
  duration_hours: number;
};

export type AvailabilityHeatmapData = {
  days: string[];
  hours: number[];
  cells: AvailabilityCell[];
  best_slots: AvailabilitySlot[];
  availability_pct: number;
};

export async function fetchAvailabilityHeatmap(refDate?: string): Promise<AvailabilityHeatmapData> {
  const qs = refDate ? `?date=${refDate}` : '';
  return fetchApi<AvailabilityHeatmapData>(`/analytics/availability${qs}`);
}

export type ApiEvent = {
  id: string;
  user_id: string;
  title: string;
  date: string;
  start_time: string;
  duration_minutes: number;
  participants?: string;
  recurrence_rule?: string | null;
  recurrence_until?: string | null;
  category?: string | null;
  description: string;
  location_url?: string | null;
  priority: 'low' | 'normal' | 'important';
  tags: string[];
  reminder_minutes?: number | null;
  external_ids?: Record<string, string>;
  sync_status?: string;
  last_synced_at?: string | null;
};

export async function restoreEvent(eventId: string): Promise<ApiEvent> {
  return fetchApi<ApiEvent>(`/events/${eventId}/restore`, { method: 'POST' });
}

export async function fetchEventsExpanded(
  fromDate: string,
  toDate: string,
): Promise<ApiEvent[]> {
  const qs = new URLSearchParams({
    expand: 'true',
    from: fromDate,
    to: toDate,
  });
  return fetchApi<ApiEvent[]>(`/events?${qs.toString()}`);
}

export async function exportIcs(retry = true): Promise<Blob> {
  const token = localStorage.getItem('token');
  const timeout = requestSignal();
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/export/ics`, {
      headers: { 'X-Timezone': userTimezone(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(timeout.signal ? { signal: timeout.signal } : {}),
      cache: 'no-store',
    });
  } catch (error: unknown) {
    console.debug(`[${API_CLIENT_BUILD}] export failed`, error);
    if (timeout.didTimeout()) {
      throw new ApiError(408, { detail: TIMEOUT_MESSAGE }, TIMEOUT_MESSAGE);
    }
    throw new ApiError(0, { detail: NETWORK_MESSAGE }, NETWORK_MESSAGE);
  } finally {
    timeout.dispose();
  }
  if (response.status === 401 && retry) {
    const outcome = await refreshAccessToken();
    if (outcome === 'refreshed') return exportIcs(false);
    if (outcome === 'unavailable') {
      throw new ApiError(503, { detail: SERVICE_UNAVAILABLE_MESSAGE }, SERVICE_UNAVAILABLE_MESSAGE);
    }
  }
  if (!response.ok) {
    const errorData = await responseData(response);
    throw new ApiError(response.status, errorData, 'Failed to export calendar');
  }
  return response.blob();
}

export type IcsImportResult = {
  imported: number;
  skipped: number;
  errors: string[];
  events: ApiEvent[];
};

export async function importIcs(file: File): Promise<IcsImportResult> {
  const body = new FormData();
  body.append('file', file);
  return fetchApi<IcsImportResult>('/events/import-ics', {
    method: 'POST',
    body,
  });
}

export type IntegrationStatus = {
  provider: string;
  connected: boolean;
  enabled: boolean;
  configured: boolean;
  status: 'ready' | 'connected' | 'foundation_ready' | 'configuration_required' | string;
  metadata: Record<string, unknown>;
  updated_at?: string | null;
};

export type WebhookEventType =
  | 'event.created'
  | 'event.updated'
  | 'event.deleted'
  | 'event.restored';

export type WebhookSubscription = {
  id: string;
  url: string;
  event_types: WebhookEventType[];
  description: string;
  active: boolean;
  created_at?: string | null;
};

export type WebhookSubscriptionCreated = WebhookSubscription & {
  signing_secret: string;
};

export async function fetchIntegrations(): Promise<IntegrationStatus[]> {
  return fetchApi<IntegrationStatus[]>('/integrations');
}

export async function fetchWebhooks(): Promise<WebhookSubscription[]> {
  return fetchApi<WebhookSubscription[]>('/webhooks');
}

export async function createWebhook(input: {
  url: string;
  description?: string;
  event_types?: WebhookEventType[];
}): Promise<WebhookSubscriptionCreated> {
  return fetchApi<WebhookSubscriptionCreated>('/webhooks', {
    method: 'POST',
    body: JSON.stringify({
      url: input.url,
      description: input.description || '',
      event_types: input.event_types || [
        'event.created',
        'event.updated',
        'event.deleted',
      ],
    }),
  });
}

export async function deleteWebhook(subscriptionId: string): Promise<void> {
  await fetchApi(`/webhooks/${subscriptionId}`, { method: 'DELETE' });
}

/**
 * Sign out everywhere: the API revokes every refresh token of the account,
 * then local tokens are dropped. Local sign-out happens even if the API call
 * fails, so a dead network never traps the user in a session.
 */
export async function signOut(): Promise<void> {
  const token = localStorage.getItem('token');
  try {
    if (token) {
      await fetch(`${API_BASE_URL}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
    }
  } catch (error: unknown) {
    console.debug(`[${API_CLIENT_BUILD}] remote sign-out failed`, error);
  } finally {
    clearSession(false);
  }
}

/** Account-level preferences as the API stores them (all optional). */
export type RemotePreferences = {
  timezone?: string | null;
  locale?: 'en' | 'id' | null;
  default_duration?: number | null;
  work_start?: string | null;
  work_end?: string | null;
  email_reminders?: boolean | null;
};

export async function fetchRemotePreferences(): Promise<RemotePreferences> {
  return fetchApi<RemotePreferences>('/me/preferences');
}

export async function saveRemotePreferences(prefs: RemotePreferences): Promise<RemotePreferences> {
  return fetchApi<RemotePreferences>('/me/preferences', { method: 'PUT', body: JSON.stringify(prefs) });
}

/** Ask for a reset email. The answer never reveals whether the account exists. */
export async function requestPasswordReset(email: string): Promise<void> {
  await fetchApi<unknown>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
}

/** Set a new password with the token from the reset link. */
export async function resetPassword(token: string, newPassword: string): Promise<void> {
  await fetchApi<null>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token, new_password: newPassword }),
  });
}

/** Change the password; the server re-checks the current one first. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await fetchApi<null>('/auth/password', {
    method: 'POST',
    body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
  });
}

/** Permanently delete the account and all of its data on the server. */
export async function deleteAccount(): Promise<void> {
  await fetchApi<null>('/auth/me', { method: 'DELETE' });
  clearSession(false);
}

/** Private calendar subscription link (webcal). Both urls are null when off. */
export type CalendarFeed = { url: string | null; webcal_url: string | null };

export async function getCalendarFeed(): Promise<CalendarFeed> {
  return fetchApi<CalendarFeed>('/me/calendar-feed');
}

/** Turn the feed on, or replace its link (subscriptions to the old one stop). */
export async function createCalendarFeed(): Promise<CalendarFeed> {
  return fetchApi<CalendarFeed>('/me/calendar-feed', { method: 'POST' });
}

export async function deleteCalendarFeed(): Promise<void> {
  await fetchApi<null>('/me/calendar-feed', { method: 'DELETE' });
}

/** Events whose title, notes, people, link, category or tags contain every word. */
export async function searchEvents(query: string, limit = 20): Promise<ApiEvent[]> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  return fetchApi<ApiEvent[]>(`/events/search?${params.toString()}`);
}
