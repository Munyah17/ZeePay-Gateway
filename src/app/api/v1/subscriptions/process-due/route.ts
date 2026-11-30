import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { processDueSubscriptions } from '@/lib/services/subscription-service';
import { publicErrorMessage } from '@/lib/api/errors';

function secretsEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/**
 * POST /api/v1/subscriptions/process-due
 * Billing run — charges all subscriptions whose next billing date has
 * passed. This is the auto-deduct engine and should be invoked on a
 * schedule (e.g. hourly cron, Vercel Cron, or external scheduler).
 *
 * Secured by the CRON_SECRET bearer token.
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '');
  const cronSecret = process.env.CRON_SECRET;

  // This endpoint debits real money — refuse to run without an
  // explicitly configured secret in ANY environment.
  if (!cronSecret) {
    return NextResponse.json(
      { error: 'Misconfigured', message: 'CRON_SECRET is not set' },
      { status: 500 }
    );
  }

  if (!token || !secretsEqual(token, cronSecret)) {
    return NextResponse.json(
      { error: 'Unauthorized', message: 'Invalid or missing cron secret' },
      { status: 401 }
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const limit = parseInt(searchParams.get('limit') || '100', 10);

  try {
    const result = await processDueSubscriptions({ limit });
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error processing due subscriptions:', error);
    return NextResponse.json(
      { error: 'Failed to process subscriptions', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}

/**
 * GET /api/v1/subscriptions/process-due
 * Also allow GET so schedulers that only issue GET requests
 * (e.g. Vercel Cron) can trigger the billing run.
 */
export async function GET(request: NextRequest) {
  return POST(request);
}
