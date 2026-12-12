import { createClient } from '@supabase/supabase-js';

// Some networks in India do not resolve supabase.co, so sign-in goes through our own address and
// vercel.json passes it on. VITE_SUPABASE_URL is only needed where nothing does that, such as local work.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || window.location.origin;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
if (!key) throw new Error('VITE_SUPABASE_ANON_KEY must be set');

/** Used for sign-in only. All lab data goes through our own API. */
export const supabase = createClient(url, key);
