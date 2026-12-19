import { createClient } from '@supabase/supabase-js';
import { env } from './env';

// Server-side privileged client (NEVER expose SUPABASE_SERVICE_ROLE_KEY to browser)
export const supabaseAdmin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

// Public/user-scoped client for auth verification flows
export const supabasePublic = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});
