import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiKey, isErrorResponse } from '@/lib/auth/middleware';
import { createPayment, chargeSavedPaymentMethod, listPayments } from '@/lib/services/payment-service';
import { getProduct } from '@/lib/services/product-service';
import { rateLimit, rateLimitExceeded } from '@/lib/security/rate-limit';
import { z } from 'zod';
import { publicErrorMessage } from '@/lib/api/errors';

// Validation schema for creating a payment
const createPaymentSchema = z.object({
  // amount/currency are optional when productId is given — the price
  // is resolved server-side from the merchant's catalogue so a
  // storefront never sets its own prices.
  amount: z.number().positive().optional(),
  currency: z.string().length(3).optional(),
  // Back-store sale: charge for a catalogue product. quantity defaults
  // to 1; amount = product.price * quantity.
  productId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional(),
  reference: z.string().min(1).max(255),
  returnUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
  customerEmail: z.string().email().optional(),
  customerPhone: z.string().optional(),
  // Merchant's own customer id — get-or-creates a customer record and
  // associates the payment with it
  customerReference: z.string().min(1).max(255).optional(),
  metadata: z.record(z.string(), z.any()).optional(),
  idempotencyKey: z.string().optional(),
  paymentMethodId: z.string().uuid().optional(),
  // One-click: charge a previously tokenised payment method directly —
  // no checkout redirect, customer authorises with a single click
  savedPaymentMethodId: z.string().uuid().optional(),
  // Request card tokenisation during this payment (createRegistration)
  saveCardForReuse: z.boolean().optional(),
});

/**
 * POST /api/v1/payments
 * Create a new payment
 */
export async function POST(request: NextRequest) {
  // Authenticate request
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const { merchantId, environment } = authResult;

  const rl = rateLimit(`payments:${merchantId}`, 120, 60_000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  // Parse and validate request body
  const body = await request.json();
  const validationResult = createPaymentSchema.safeParse(body);

  if (!validationResult.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: validationResult.error.issues },
      { status: 400 }
    );
  }

  const input = validationResult.data;

  // Resolve the charge amount. With productId the catalogue is the
  // source of truth — amount = price × quantity in the product's
  // currency; otherwise the caller must send amount + currency.
  let amount = input.amount;
  let currency = input.currency;

  if (input.productId) {
    const product = await getProduct(input.productId, merchantId);
    if (!product || !product.isActive) {
      return NextResponse.json(
        { error: 'Product not found or inactive' },
        { status: 400 }
      );
    }
    const quantity = input.quantity ?? 1;
    amount = Math.round(product.price * quantity * 100) / 100;
    currency = product.currency;
  }

  if (amount === undefined || !currency) {
    return NextResponse.json(
      { error: 'Provide productId or amount + currency' },
      { status: 400 }
    );
  }

  try {
    // One-click payment — charge a tokenised saved method directly
    if (input.savedPaymentMethodId) {
      const payment = await chargeSavedPaymentMethod({
        merchantId,
        input: {
          savedPaymentMethodId: input.savedPaymentMethodId,
          amount,
          currency,
          reference: input.reference,
          productId: input.productId,
          returnUrl: input.returnUrl,
          customerEmail: input.customerEmail,
          customerPhone: input.customerPhone,
          metadata: {
            ...input.metadata,
            ...(input.productId ? { productId: input.productId, quantity: input.quantity ?? 1 } : {}),
          },
          idempotencyKey: input.idempotencyKey,
        },
      });
      return NextResponse.json(payment, { status: 201 });
    }

    const payment = await createPayment({
      merchantId,
      input: {
        amount,
        currency,
        reference: input.reference,
        returnUrl: input.returnUrl,
        cancelUrl: input.cancelUrl,
        customerEmail: input.customerEmail,
        customerPhone: input.customerPhone,
        metadata: {
          ...input.metadata,
          // Card tokenisation during checkout (ZimSwitch: createRegistration)
          ...(input.saveCardForReuse ? { createRegistration: true } : {}),
          ...(input.customerReference ? { customerReference: input.customerReference } : {}),
          ...(input.productId ? { productId: input.productId, quantity: input.quantity ?? 1 } : {}),
        },
      },
      idempotencyKey: input.idempotencyKey,
      paymentMethodId: input.paymentMethodId,
      productId: input.productId,
      environment,
      customerReference: input.customerReference,
    });

    return NextResponse.json(payment, { status: 201 });
  } catch (error) {
    console.error('Error creating payment:', error);
    return NextResponse.json(
      { error: 'Failed to create payment', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}

/**
 * GET /api/v1/payments
 * List payments for a merchant
 */
export async function GET(request: NextRequest) {
  // Authenticate request
  const authResult = await authenticateApiKey(request);
  if (isErrorResponse(authResult)) {
    return authResult;
  }

  const { merchantId } = authResult;

  // Parse query parameters
  const searchParams = request.nextUrl.searchParams;
  const limit = parseInt(searchParams.get('limit') || '50', 10);
  const offset = parseInt(searchParams.get('offset') || '0', 10);
  const status = searchParams.get('status') || undefined;

  try {
    const payments = await listPayments(merchantId, { limit, offset, status });

    return NextResponse.json({
      data: payments,
      pagination: {
        limit,
        offset,
        count: payments.length,
      },
    });
  } catch (error) {
    console.error('Error listing payments:', error);
    return NextResponse.json(
      { error: 'Failed to list payments', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
