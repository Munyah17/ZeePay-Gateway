import { NextRequest, NextResponse } from 'next/server';
import { approveSubscription } from '@/lib/services/subscription-service';
import { authenticateApiKey, isErrorResponse } from '@/lib/auth/middleware';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { publicErrorMessage } from '@/lib/api/errors';

/**
 * POST /api/v1/subscriptions/:id/approve
 * Mark a pending subscription's mandate as approved.
 *
 * Called by the merchant backend once the customer completes mandate
 * authorization (EcoCash PIN prompt, InnBucks approval, or card
 * 3DS/tokenization). Authenticated + merchant-scoped — only the
 * merchant that owns the subscription can approve it.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const rl = rateLimit(`sub-approve:${authResult.merchantId}`, 60, 60_000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const { id: subscriptionId } = await params;

  try {
    const subscription = await approveSubscription(subscriptionId, authResult.merchantId);
    return NextResponse.json(subscription);
  } catch (error) {
    console.error('Error approving subscription:', error);
    return NextResponse.json(
      { error: 'Failed to approve subscription', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
