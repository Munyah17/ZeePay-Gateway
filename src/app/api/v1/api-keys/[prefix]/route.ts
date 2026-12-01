import { NextRequest, NextResponse } from 'next/server';
import {
  authenticateMerchant,
  isErrorResponse,
} from '@/lib/auth/middleware';
import { revokeApiKey } from '@/lib/auth/api-keys';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { z } from 'zod';
import { publicErrorMessage } from '@/lib/api/errors';

const prefixSchema = z
  .string()
  .regex(/^zp_(test|live)_[A-Za-z0-9]{6,64}$/, 'Invalid API key prefix');

/**
 * DELETE /api/v1/api-keys/:prefix
 * Revoke (deactivate) an API key belonging to the authenticated merchant.
 * Revocation is scoped by merchant_id — a key prefix alone cannot
 * revoke another merchant's key.
 */
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ prefix: string }> }
) {
  const authResult = await authenticateMerchant(request);
  if (isErrorResponse(authResult)) return authResult;

  const rl = rateLimit(`apikey-revoke:${authResult.merchantId}`, 30, 60 * 60 * 1000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const { prefix } = await params;
  const validationResult = prefixSchema.safeParse(prefix);
  if (!validationResult.success) {
    return NextResponse.json(
      { error: 'Invalid API key prefix', details: validationResult.error.issues },
      { status: 400 }
    );
  }

  try {
    await revokeApiKey(authResult.merchantId, validationResult.data);
    return NextResponse.json({ data: { revoked: true } });
  } catch (error) {
    console.error('Revoke API key error:', error);
    return NextResponse.json(
      { error: 'Failed to revoke API key', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
