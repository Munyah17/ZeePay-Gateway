import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/database/client';
import { verifyPassword } from '@/lib/auth/password';
import { generateToken } from '@/lib/auth/jwt';
import { rateLimit, rateLimitExceeded, clientIp } from '@/lib/security/rate-limit';
import { z } from 'zod';
import { publicErrorMessage } from '@/lib/api/errors';

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1).max(128),
});

/**
 * POST /api/v1/auth/login
 * Exchange merchant user credentials for a dashboard JWT.
 * merchant_users.email is unique per merchant, not globally — try each
 * matching active user until the password verifies.
 */
export async function POST(request: NextRequest) {
  const rl = rateLimit(`login:${clientIp(request)}`, 20, 15 * 60 * 1000);
  if (!rl.ok) {
    const r = rateLimitExceeded(rl.retryAfterSec);
    return NextResponse.json(r.body, { status: r.status, headers: r.headers });
  }

  const body = await request.json().catch(() => null);
  const validationResult = loginSchema.safeParse(body);
  if (!validationResult.success) {
    return NextResponse.json(
      { error: 'Invalid request body', details: validationResult.error.issues },
      { status: 400 }
    );
  }
  const { email, password } = validationResult.data;

  try {
    // Case-insensitive exact match (escape LIKE wildcards in user input)
    const emailPattern = email.replace(/[%_\\]/g, (c) => `\\${c}`);
    const { data: users, error } = await supabaseAdmin
      .from('merchant_users')
      .select('id, merchant_id, email, password_hash, role, is_active')
      .ilike('email', emailPattern)
      .eq('is_active', true);

    if (error) throw new Error(`User lookup failed: ${error.message}`);

    let matched: (typeof users)[number] | undefined;
    for (const u of users || []) {
      if (await verifyPassword(password, u.password_hash)) {
        matched = u;
        break;
      }
    }

    if (!matched) {
      return NextResponse.json(
        { error: 'Invalid credentials' },
        { status: 401 }
      );
    }

    const { data: merchant } = await supabaseAdmin
      .from('merchants')
      .select('id, business_name, status')
      .eq('id', matched.merchant_id)
      .single();

    const token = generateToken({
      userId: matched.id,
      merchantId: matched.merchant_id,
      email: matched.email,
      role: matched.role,
    });

    return NextResponse.json({
      user: { id: matched.id, email: matched.email, role: matched.role },
      merchant: merchant
        ? { id: merchant.id, businessName: merchant.business_name, status: merchant.status }
        : null,
      token,
    });
  } catch (error) {
    console.error('Login error:', error);
    return NextResponse.json(
      { error: 'Login failed', message: publicErrorMessage(error) },
      { status: 500 }
    );
  }
}
