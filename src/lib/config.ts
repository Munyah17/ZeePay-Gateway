const isProd = process.env.NODE_ENV === 'production';
// `next build` collects page data with NODE_ENV=production — secret
// validation must not fail the build; it runs at request time instead.
const isBuildPhase = process.env.NEXT_PHASE === 'phase-production-build';

/**
 * Resolve a secret env var. In production the variable MUST be set to
 * a real value — dev placeholders and missing vars fail fast at
 * runtime rather than silently shipping 'dev-secret-change-in-production'.
 * During `next build` the check is skipped so CI/Vercel builds succeed;
 * missing secrets surface on the first real request instead.
 */
function secret(name: string, devFallback: string): string {
  const value = process.env[name];
  const invalid = !value || /dev-|placeholder|change-in-production/i.test(value);
  if (isProd && !isBuildPhase && invalid) {
    throw new Error(
      `Environment variable ${name} must be set to a real secret in production`
    );
  }
  return value || devFallback;
}

export const config = {
  supabase: {
    url: secret('NEXT_PUBLIC_SUPABASE_URL', 'https://placeholder.supabase.co'),
    anonKey: secret('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'placeholder-anon-key'),
    serviceRoleKey: secret('SUPABASE_SERVICE_ROLE_KEY', 'placeholder-service-role-key'),
  },
  jwt: {
    secret: secret('JWT_SECRET', 'dev-secret-change-in-production'),
  },
  encryption: {
    key: secret('ENCRYPTION_KEY', 'dev-encryption-key-change-in-production'),
  },
  app: {
    baseUrl: process.env.APP_BASE_URL || 'http://localhost:5050',
  },
  environment: process.env.NODE_ENV || 'development',
} as const;
