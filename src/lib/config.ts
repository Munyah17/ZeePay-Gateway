const isProd = process.env.NODE_ENV === 'production';

/**
 * Resolve a secret env var. In production the variable MUST be set to
 * a real value — dev placeholders and missing vars fail fast at boot
 * rather than silently shipping 'dev-secret-change-in-production'.
 */
function secret(name: string, devFallback: string): string {
  const value = process.env[name];
  if (isProd) {
    if (!value || /dev-|placeholder|change-in-production/i.test(value)) {
      throw new Error(
        `Environment variable ${name} must be set to a real secret in production`
      );
    }
    return value;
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
