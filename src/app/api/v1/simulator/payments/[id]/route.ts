import { NextRequest, NextResponse } from 'next/server';
import { providerRegistry } from '@/lib/providers/registry';
import { PaymentStatus } from '@/types/provider';
import { authenticateApiKey, isErrorResponse } from '@/lib/auth/middleware';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { publicErrorMessage } from '@/lib/api/errors';

/**
 * POST /api/v1/simulator/payments/:id
 * Simulate payment status changes (test mode only).
 * Requires a merchant API key — this endpoint mutates provider state
 * and must never be anonymously callable.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const rl = rateLimit(`simulator:${authResult.merchantId}`, 60, 60_000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const body = await request.json();
  const { status } = body;
  const { id: paymentId } = await params;

  if (!status || !['pending', 'processing', 'succeeded', 'failed', 'cancelled'].includes(status)) {
    return NextResponse.json(
      { error: 'Invalid status. Must be one of: pending, processing, succeeded, failed, cancelled' },
      { status: 400 }
    );
  }

  try {
    const mockProvider = providerRegistry.get('mock');
    if (!mockProvider) {
      return NextResponse.json(
        { error: 'Mock provider not available' },
        { status: 500 }
      );
    }

    // Cast to access simulator methods
    const simulator = mockProvider as any;
    if (typeof simulator.simulatePaymentStatus !== 'function') {
      return NextResponse.json(
        { error: 'Simulator not available' },
        { status: 500 }
      );
    }

    // Simulate the status change
    simulator.simulatePaymentStatus(paymentId, status as PaymentStatus);

    return NextResponse.json({
      success: true,
      paymentId,
      status,
    });
  } catch (error) {
    console.error('Error simulating payment:', error);
    return NextResponse.json(
      { error: 'Failed to simulate payment', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}

/**
 * GET /api/v1/simulator/payments/:id
 * Get simulated payment details
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const rl = rateLimit(`simulator:${authResult.merchantId}`, 60, 60_000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const { id: paymentId } = await params;
  
  try {
    const mockProvider = providerRegistry.get('mock');
    if (!mockProvider) {
      return NextResponse.json(
        { error: 'Mock provider not available' },
        { status: 500 }
      );
    }

    const simulator = mockProvider as any;
    if (typeof simulator.getAllPayments !== 'function') {
      return NextResponse.json(
        { error: 'Simulator not available' },
        { status: 500 }
      );
    }

    const allPayments = simulator.getAllPayments();
    const payment = allPayments.find((p: any) => p.providerReference === paymentId);

    if (!payment) {
      return NextResponse.json(
        { error: 'Payment not found in simulator' },
        { status: 404 }
      );
    }

    return NextResponse.json(payment);
  } catch (error) {
    console.error('Error getting simulated payment:', error);
    return NextResponse.json(
      { error: 'Failed to get simulated payment', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
