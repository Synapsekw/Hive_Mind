// Fixed when the app is built (esbuild `define`): the site the window shows and the bridge
// trusts, and the public project address and publishable key the sync signs in with. Nothing
// secret is ever here.
declare const __HIVE_SITE_ORIGIN__: string;
declare const __HIVE_SUPABASE_URL__: string;
declare const __HIVE_PUBLISHABLE_KEY__: string;
export const SITE_ORIGIN = __HIVE_SITE_ORIGIN__;
export const SUPABASE_URL = __HIVE_SUPABASE_URL__;
export const PUBLISHABLE_KEY = __HIVE_PUBLISHABLE_KEY__;
