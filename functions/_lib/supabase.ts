/**
 * Lightweight Supabase PostgREST REST Client for Cloudflare Workers
 * Uses Web Standard fetch() directly to `${SUPABASE_URL}/rest/v1/...`.
 * Zero external SDK overhead, safe URL-encoded filter parameters.
 */

import type { PagesEnv } from './types.ts';

export class SupabaseError extends Error {
  status: number;
  details: string;

  constructor(message: string, status = 500, details = '') {
    super(message);
    this.name = 'SupabaseError';
    this.status = status;
    this.details = details;
  }
}

function getBaseUrl(env: PagesEnv): string {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  if (!url) {
    throw new SupabaseError('SUPABASE_URL environment variable is not configured', 503);
  }
  return url;
}

function getHeaders(env: PagesEnv, extra: Record<string, string> = {}): HeadersInit {
  const key = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!key) {
    throw new SupabaseError('SUPABASE_SERVICE_ROLE_KEY environment variable is not configured', 503);
  }
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

/**
 * Safely encode a value for PostgREST filter expressions (e.g. eq.<val>)
 */
export function pgVal(value: string | number | boolean): string {
  return encodeURIComponent(String(value));
}

export async function sbSelect<T>(
  env: PagesEnv,
  table: string,
  query = 'select=*'
): Promise<T[]> {
  const base = getBaseUrl(env);
  const url = `${base}/rest/v1/${table}${query ? `?${query}` : ''}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: getHeaders(env),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new SupabaseError(`Supabase SELECT failed on ${table}`, res.status, details);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function sbSelectOne<T>(
  env: PagesEnv,
  table: string,
  query: string
): Promise<T | null> {
  const rows = await sbSelect<T>(env, table, `${query}${query ? '&' : ''}limit=1`);
  return rows.length > 0 ? rows[0] : null;
}

export async function sbInsert<T>(
  env: PagesEnv,
  table: string,
  payload: Record<string, unknown> | Array<Record<string, unknown>>
): Promise<T[]> {
  const base = getBaseUrl(env);
  const res = await fetch(`${base}/rest/v1/${table}`, {
    method: 'POST',
    headers: getHeaders(env, { Prefer: 'return=representation' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new SupabaseError(`Supabase INSERT failed on ${table}`, res.status, details);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function sbUpsert<T>(
  env: PagesEnv,
  table: string,
  payload: Record<string, unknown> | Array<Record<string, unknown>>,
  onConflict = 'id'
): Promise<T[]> {
  const base = getBaseUrl(env);
  const res = await fetch(`${base}/rest/v1/${table}?on_conflict=${encodeURIComponent(onConflict)}`, {
    method: 'POST',
    headers: getHeaders(env, {
      Prefer: 'resolution=merge-duplicates,return=representation',
    }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new SupabaseError(`Supabase UPSERT failed on ${table}`, res.status, details);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function sbUpdate<T>(
  env: PagesEnv,
  table: string,
  filterQuery: string,
  patch: Record<string, unknown>
): Promise<T[]> {
  const base = getBaseUrl(env);
  const res = await fetch(`${base}/rest/v1/${table}?${filterQuery}`, {
    method: 'PATCH',
    headers: getHeaders(env, { Prefer: 'return=representation' }),
    body: JSON.stringify(patch),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new SupabaseError(`Supabase UPDATE failed on ${table}`, res.status, details);
  }
  const data = await res.json();
  return Array.isArray(data) ? (data as T[]) : [];
}

export async function sbDelete(
  env: PagesEnv,
  table: string,
  filterQuery: string
): Promise<void> {
  const base = getBaseUrl(env);
  const res = await fetch(`${base}/rest/v1/${table}?${filterQuery}`, {
    method: 'DELETE',
    headers: getHeaders(env),
  });
  if (!res.ok) {
    const details = await res.text().catch(() => '');
    throw new SupabaseError(`Supabase DELETE failed on ${table}`, res.status, details);
  }
}
