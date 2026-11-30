import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiKey, isErrorResponse } from '@/lib/auth/middleware';
import { listSubscriptionCharges } from '@/lib/services/subscription-service';
import { publicErrorMessage } from '@/lib/api/errors';

/**
 * GET /api/v1/subscriptions/:id/charges
 * Billing history for a subscription — every auto-deduct attempt
 * with the linked payment's final status.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const { merchantId } = authResult;
  const { id: subscriptionId } = await params;

  try {
    const charges = await listSubscriptionCharges(subscriptionId, merchantId);
    return NextResponse.json({ data: charges });
  } catch (error) {
    const notFound = error instanceof Error && /not found/i.test(error.message);
    return NextResponse.json(
      { error: notFound ? 'Subscription not found' : 'Failed to list charges', message: publicErrorMessage(error) },
      { status: notFound ? 404 : 500 }
    );
  }
}
