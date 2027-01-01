/// <reference path="../.astro/types.d.ts" />

interface ImportMetaEnv {
    readonly PUBLIC_SUPABASE_URL: string;
    readonly PUBLIC_PWA_ORIGIN?: string;
}

interface ImportMeta {
    readonly env: ImportMetaEnv;
}
