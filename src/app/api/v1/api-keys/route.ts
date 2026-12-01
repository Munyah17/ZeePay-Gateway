import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateMerchant,
  isErrorResponse,
} from '@/lib/auth/middleware';
import { generateApiKey, listApiKeys } from '@/lib/auth/api-keys';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { z } from 'zod';
import { publicErrorMessage } from '@/lib/api/errors';

const createKeySchema = z.object({
  environment: z.enum(['test', 'live']),
});

/**
 * GET /api/v1/api-keys
 * List the merchant's API keys (safe metadata only — hashes never leave
 * the database). Accepts dashboard JWT or an existing API key.
 */
export async function GET(request: NextRequest) {
  const authResult = await authenticateMerchant(request);
  if (isErrorResponse(authResult)) return authResult;

  try {
    const keys = await listApiKeys(authResult.merchantId);
    return NextResponse.json({
      data: keys.map((k) => ({
        id: k.id,
        keyPrefix: k.key_prefix,
        environment: k.environment,
        isActive: k.is_active,
        lastUsedAt: k.last_used_at,
        createdAt: k.created_at,
        expiresAt: k.expires_at,
      })),
    });
  } catch (error) {
    console.error('List API keys error:', error);
    return NextResponse.json(
      { error: 'Failed to list API keys', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}

/**
 * POST /api/v1/api-keys
 * Create a new API key. The plaintext key is returned ONCE in this
 * response — only the bcrypt hash is stored.
 */
export async function POST(request: NextRequest) {
  const authResult = await authenticateMerchant(request);
  if (isErrorResponse(authResult)) return authResult;

  const rl = rateLimit(`apikey-create:${authResult.merchantId}`, 20, 60 * 60 * 1000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const body = await request.json().catch(() => null);
  const validationResult = createKeySchema.safeParse(body);
  if (!validationResult.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: validationResult.error.issues },
      { status: 400 }
    );
  }

  try {
    const apiKey = await generateApiKey(
      authResult.merchantId,
      validationResult.data.environment
    );
    return NextResponse.json(
      {
        data: {
          key: apiKey,
          keyPrefix: apiKey.substring(0, 20),
          environment: validationResult.data.environment,
        },
        message: 'Store this key now — it cannot be retrieved again.',
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Create API key error:', error);
    return NextResponse.json(
      { error: 'Failed to create API key', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
