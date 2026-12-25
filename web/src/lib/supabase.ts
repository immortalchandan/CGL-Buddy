import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://oqkqwszcmvvjcpbgqdsk.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_h4atRENLErYpJGUK8Nb1dg_2i8BSNcP';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
