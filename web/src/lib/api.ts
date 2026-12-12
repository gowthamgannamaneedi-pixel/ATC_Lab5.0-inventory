import { API_URL, supabase } from './supabase';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

export type Params = Record<string, string | number | boolean | null | undefined>;
const query = (params?: Params) => {
  const entries = Object.entries(params ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
};

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  // Changes are never queued while offline: by the time they were sent, the stock could be different.
  if (method !== 'GET' && !navigator.onLine)
    throw new ApiError(0, 'OFFLINE', 'You are offline. Nothing was saved. Try again once you are connected.');
  const { data } = await supabase.auth.getSession();
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers: {
        ...(data.session && { Authorization: `Bearer ${data.session.access_token}` }),
        ...(body !== undefined && !form && { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', method === 'GET' ? 'Could not reach the server. Check your connection.'
      : 'The connection dropped before the server replied. Press the button again: it will not be recorded twice.');
  }
  if (!res.ok) {
    const e = (await res.json().catch(() => null))?.error;
    throw new ApiError(res.status, e?.code ?? 'UNKNOWN', e?.message ?? 'Something went wrong');
  }
  return res;
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await send(method, path, body);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  get: <T>(path: string, params?: Params) => json<T>('GET', path + query(params)),
  post: <T = unknown>(path: string, body?: unknown) => json<T>('POST', path, body),
  put: <T = unknown>(path: string, body?: unknown) => json<T>('PUT', path, body),
  patch: <T = unknown>(path: string, body?: unknown) => json<T>('PATCH', path, body),
  del: (path: string, body?: unknown) => json<void>('DELETE', path, body),
  blob: async (method: 'GET' | 'POST', path: string, body?: unknown, params?: Params) => (await send(method, path + query(params), body)).blob(),
};

export const fileUrl = (id: string) => `${API_URL}/api/files/${id}`;

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Shrinks a photo in the browser so uploads stay small on lab Wi-Fi. */
export async function uploadImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ApiError(400, 'UPLOAD', 'That file is not an image this browser can read');
  });
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Could not process the image'))), 'image/jpeg', 0.82));
  const form = new FormData();
  form.append('file', blob, 'image.jpg');
  return (await api.post<{ id: string }>('/files', form)).id;
}
