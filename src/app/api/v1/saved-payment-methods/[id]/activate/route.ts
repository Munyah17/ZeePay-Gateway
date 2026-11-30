import { NextRequest, NextResponse } from 'next/server';
import { activateSavedPaymentMethod } from '@/lib/services/saved-payment-method-service';
import { authenticateApiKey, isErrorResponse } from '@/lib/auth/middleware';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { publicErrorMessage } from '@/lib/api/errors';

/**
 * POST /api/v1/saved-payment-methods/:id/activate
 * Finalise tokenisation after the customer completes the provider's
 * hosted flow (ZimSwitch registration widget, 3DS, wallet approval).
 *
 * Called by the merchant backend once the customer returns. Authenticated
 * + merchant-scoped — only the owning merchant can activate a method.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const rl = rateLimit(`pm-activate:${authResult.merchantId}`, 60, 60_000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const { id } = await params;

  try {
    const method = await activateSavedPaymentMethod(id, authResult.merchantId);
    return NextResponse.json(method);
  } catch (error) {
    console.error('Error activating payment method:', error);
    return NextResponse.json(
      { error: 'Failed to activate payment method', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
