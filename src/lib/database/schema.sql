-- ZeePay Database Schema
-- PostgreSQL schema for payment orchestration platform

-- Merchants table
CREATE TABLE merchants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_name VARCHAR(255) NOT NULL,
  business_email VARCHAR(255) NOT NULL UNIQUE,
  business_phone VARCHAR(50),
  country VARCHAR(2) NOT NULL DEFAULT 'ZW',
  currency VARCHAR(3) NOT NULL DEFAULT 'USD',
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, active, suspended, deleted
  verification_status VARCHAR(50) DEFAULT 'unverified', -- unverified, verified, rejected
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Merchant users table (dashboard access)
CREATE TABLE merchant_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  email VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(50) NOT NULL DEFAULT 'admin', -- admin, viewer, etc.
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(merchant_id, email)
);

-- API keys table
CREATE TABLE api_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  key_hash VARCHAR(255) NOT NULL UNIQUE,
  key_prefix VARCHAR(20) NOT NULL, -- First 8 chars for identification
  environment VARCHAR(20) NOT NULL, -- test, live
  is_active BOOLEAN DEFAULT true,
  last_used_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  expires_at TIMESTAMP WITH TIME ZONE
);

-- Payment providers table
CREATE TABLE payment_providers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(100) NOT NULL UNIQUE,
  provider_type VARCHAR(50) NOT NULL, -- mobile_money, card, wallet, transfer
  supports_test BOOLEAN DEFAULT true,
  supports_live BOOLEAN DEFAULT false,
  capabilities JSONB DEFAULT '{}', -- Supported operations: create_payment, refund, etc.
  config_schema JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Merchant provider accounts (connections to specific providers)
CREATE TABLE merchant_provider_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES payment_providers(id),
  environment VARCHAR(20) NOT NULL, -- test, live
  credentials_encrypted TEXT NOT NULL, -- Encrypted provider credentials
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(merchant_id, provider_id, environment)
);

-- Payment methods table
CREATE TABLE payment_methods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider_id UUID NOT NULL REFERENCES payment_providers(id),
  method_code VARCHAR(50) NOT NULL, -- ecocash, innbucks, visa, mastercard, etc.
  display_name VARCHAR(100) NOT NULL,
  supported_currencies VARCHAR[] DEFAULT '{USD}',
  min_amount DECIMAL(12, 2) DEFAULT 0.01,
  max_amount DECIMAL(12, 2),
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(provider_id, method_code)
);

-- Payments table (canonical payment records)
CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  merchant_reference VARCHAR(255) NOT NULL, -- Merchant's invoice/order ID
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, processing, succeeded, failed, cancelled
  checkout_url VARCHAR(500),
  return_url VARCHAR(500),
  cancel_url VARCHAR(500),
  customer_email VARCHAR(255),
  customer_phone VARCHAR(50),
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE
);

-- Payment attempts table (individual attempts to complete a payment)
CREATE TABLE payment_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  provider_id UUID NOT NULL REFERENCES payment_providers(id),
  payment_method_id UUID REFERENCES payment_methods(id),
  provider_reference VARCHAR(255), -- Reference from payment provider
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, processing, succeeded, failed
  error_message TEXT,
  error_code VARCHAR(100),
  provider_response JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE
);

-- Refunds table
CREATE TABLE refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id),
  payment_attempt_id UUID REFERENCES payment_attempts(id),
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  reason VARCHAR(500),
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, processing, succeeded, failed
  provider_reference VARCHAR(255),
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  completed_at TIMESTAMP WITH TIME ZONE
);

-- Payment mandates table (standing authorizations for auto-deduct / recurring debits)
CREATE TABLE payment_mandates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  provider_id UUID REFERENCES payment_providers(id),
  provider_name VARCHAR(50) NOT NULL, -- ecocash, innbucks, visa, etc.
  provider_reference VARCHAR(255) NOT NULL, -- Mandate/token reference at provider
  method_code VARCHAR(50) NOT NULL, -- ecocash, innbucks, visa, mastercard
  customer_email VARCHAR(255),
  customer_phone VARCHAR(50),
  amount DECIMAL(12, 2) NOT NULL, -- Max debit amount authorized
  currency VARCHAR(3) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, active, revoked, failed
  approval_url VARCHAR(500), -- URL where customer approves the mandate
  approved_at TIMESTAMP WITH TIME ZONE,
  revoked_at TIMESTAMP WITH TIME ZONE,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Subscriptions table (recurring billing schedules)
CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  mandate_id UUID NOT NULL REFERENCES payment_mandates(id),
  merchant_reference VARCHAR(255) NOT NULL, -- Merchant's subscription/plan reference
  description VARCHAR(500),
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  interval VARCHAR(20) NOT NULL, -- daily, weekly, monthly, yearly
  interval_count INTEGER NOT NULL DEFAULT 1, -- e.g. every 2 months
  customer_email VARCHAR(255),
  customer_phone VARCHAR(50),
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, active, past_due, paused, cancelled
  next_billing_date TIMESTAMP WITH TIME ZONE, -- When the next auto-deduct runs
  last_billed_at TIMESTAMP WITH TIME ZONE,
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3, -- Failures before cancelling
  locked_at TIMESTAMP WITH TIME ZONE, -- Billing-run claim; prevents concurrent double-charges
  start_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  end_date TIMESTAMP WITH TIME ZONE, -- Optional subscription end
  cancelled_at TIMESTAMP WITH TIME ZONE,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Subscription charges table (links each auto-deduct attempt to a payment)
CREATE TABLE subscription_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES payments(id),
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, succeeded, failed
  attempt_number INTEGER NOT NULL DEFAULT 1,
  billing_period TIMESTAMP WITH TIME ZONE, -- Which billing cycle this attempt belongs to (idempotency)
  error_message TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Payouts table (disbursements to customer wallets)
CREATE TABLE payouts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  provider_name VARCHAR(50) NOT NULL, -- ecocash, etc.
  service_type VARCHAR(50) NOT NULL, -- enterprise_cash_in, change_disbursement, merchant_to_subscriber
  external_reference VARCHAR(255) NOT NULL,
  provider_reference VARCHAR(255), -- Provider's transaction id (e.g. CI260807.…)
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  recipient_msisdn VARCHAR(20) NOT NULL,
  beneficiary_reference VARCHAR(255),
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, processing, succeeded, failed
  error_message TEXT,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(merchant_id, external_reference)
);

-- Products table (merchant catalogue — ZeePay as back store)
CREATE TABLE products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  external_reference VARCHAR(255), -- Merchant's SKU/product id (idempotent create key)
  name VARCHAR(255) NOT NULL,
  description TEXT,
  price DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  images JSONB DEFAULT '[]', -- Array of image URLs
  category VARCHAR(100),
  stock_quantity INTEGER, -- NULL = unlimited / digital goods
  is_active BOOLEAN NOT NULL DEFAULT true,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(merchant_id, external_reference)
);

-- Link payments to the catalogue product they were created for
ALTER TABLE payments ADD COLUMN product_id UUID REFERENCES products(id);

-- Webhook endpoints table
CREATE TABLE webhook_endpoints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  url VARCHAR(500) NOT NULL,
  secret VARCHAR(255) NOT NULL,
  events VARCHAR[] NOT NULL DEFAULT '{payment.succeeded,payment.failed,payment.refunded}',
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Webhook events table (durable event records)
CREATE TABLE webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type VARCHAR(100) NOT NULL,
  data JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Webhook deliveries table (delivery attempts and responses)
CREATE TABLE webhook_deliveries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  webhook_endpoint_id UUID NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  webhook_event_id UUID NOT NULL REFERENCES webhook_events(id),
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, delivered, failed
  http_status_code INTEGER,
  response_body TEXT,
  attempt_count INTEGER DEFAULT 0,
  next_retry_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  delivered_at TIMESTAMP WITH TIME ZONE
);

-- Idempotency keys table (duplicate-request protection)
CREATE TABLE idempotency_keys (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  idempotency_key VARCHAR(255) NOT NULL,
  resource_type VARCHAR(50) NOT NULL, -- payment, refund, etc.
  resource_id UUID NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(merchant_id, idempotency_key)
);

-- Settlement records table
CREATE TABLE settlement_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES merchants(id),
  provider_id UUID NOT NULL REFERENCES payment_providers(id),
  settlement_reference VARCHAR(255) NOT NULL,
  settlement_date DATE NOT NULL,
  amount DECIMAL(12, 2) NOT NULL,
  currency VARCHAR(3) NOT NULL,
  fee_amount DECIMAL(12, 2) NOT NULL,
  net_amount DECIMAL(12, 2) NOT NULL,
  status VARCHAR(50) NOT NULL DEFAULT 'pending', -- pending, completed, failed
  transaction_count INTEGER NOT NULL,
  metadata JSONB DEFAULT '{}',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Audit logs table (security-sensitive administrative activity)
CREATE TABLE audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID REFERENCES merchants(id),
  user_id UUID REFERENCES merchant_users(id),
  action VARCHAR(100) NOT NULL,
  resource_type VARCHAR(50),
  resource_id UUID,
  old_values JSONB,
  new_values JSONB,
  ip_address VARCHAR(45),
  user_agent TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX idx_payments_merchant_id ON payments(merchant_id);
CREATE INDEX idx_payments_status ON payments(status);
CREATE INDEX idx_payments_merchant_reference ON payments(merchant_reference);
CREATE INDEX idx_payment_mandates_merchant_id ON payment_mandates(merchant_id);
CREATE INDEX idx_payment_mandates_status ON payment_mandates(status);
CREATE INDEX idx_subscriptions_merchant_id ON subscriptions(merchant_id);
CREATE INDEX idx_subscriptions_status ON subscriptions(status);
CREATE INDEX idx_subscriptions_next_billing ON subscriptions(next_billing_date) WHERE status = 'active';
CREATE INDEX idx_subscription_charges_subscription_id ON subscription_charges(subscription_id);
CREATE INDEX idx_subscription_charges_dedupe ON subscription_charges(subscription_id, billing_period, attempt_number);
CREATE INDEX idx_subscriptions_due ON subscriptions(status, next_billing_date);
CREATE INDEX idx_subscriptions_merchant_status ON subscriptions(merchant_id, status);
CREATE INDEX idx_payment_mandates_provider_reference ON payment_mandates(provider_reference);
CREATE INDEX idx_payouts_merchant_id ON payouts(merchant_id);
CREATE INDEX idx_payouts_status ON payouts(status);
CREATE INDEX idx_payouts_external_reference ON payouts(external_reference);
CREATE INDEX idx_products_merchant_id ON products(merchant_id);
CREATE INDEX idx_products_is_active ON products(is_active);
CREATE INDEX idx_payments_product_id ON payments(product_id);
CREATE INDEX idx_payment_attempts_payment_id ON payment_attempts(payment_id);
CREATE INDEX idx_payment_attempts_provider_reference ON payment_attempts(provider_reference);
CREATE INDEX idx_webhook_deliveries_endpoint_id ON webhook_deliveries(webhook_endpoint_id);
CREATE INDEX idx_webhook_deliveries_status ON webhook_deliveries(status);
CREATE INDEX idx_idempotency_keys_key ON idempotency_keys(idempotency_key);
CREATE INDEX idx_settlement_records_merchant_id ON settlement_records(merchant_id);
CREATE INDEX idx_audit_logs_merchant_id ON audit_logs(merchant_id);
CREATE INDEX idx_audit_logs_created_at ON audit_logs(created_at);

-- Trigger to update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Apply the trigger to all relevant tables
CREATE TRIGGER update_merchants_updated_at BEFORE UPDATE ON merchants
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_merchant_users_updated_at BEFORE UPDATE ON merchant_users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_merchant_provider_accounts_updated_at BEFORE UPDATE ON merchant_provider_accounts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payment_providers_updated_at BEFORE UPDATE ON payment_providers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payments_updated_at BEFORE UPDATE ON payments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payment_attempts_updated_at BEFORE UPDATE ON payment_attempts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_refunds_updated_at BEFORE UPDATE ON refunds
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payment_mandates_updated_at BEFORE UPDATE ON payment_mandates
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscriptions_updated_at BEFORE UPDATE ON subscriptions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_subscription_charges_updated_at BEFORE UPDATE ON subscription_charges
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_payouts_updated_at BEFORE UPDATE ON payouts
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_products_updated_at BEFORE UPDATE ON products
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_webhook_endpoints_updated_at BEFORE UPDATE ON webhook_endpoints
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_settlement_records_updated_at BEFORE UPDATE ON settlement_records
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

-- ============================================================
-- Seed: payment providers
-- ============================================================

INSERT INTO payment_providers (name, provider_type, supports_test, supports_live, capabilities, config_schema)
VALUES
  ('ecocash', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": true}',
   '{
     "onlineUsername": {"label": "Instant Payment username", "required": true},
     "onlinePassword": {"label": "Instant Payment password", "required": true, "secret": true},
     "merchantCode": {"label": "Merchant code", "required": true},
     "merchantNumber": {"label": "Merchant MSISDN (263...)", "required": true},
     "merchantPin": {"label": "Merchant PIN", "required": true, "secret": true},
     "clientId": {"label": "EPG X-Client-Id", "required": false},
     "clientSecret": {"label": "EPG X-Client-Secret", "required": false, "secret": true},
     "username": {"label": "EPG channel API user", "required": false},
     "password": {"label": "EPG channel password", "required": false, "secret": true},
     "encryptionKey": {"label": "EPG encryption key", "required": false, "secret": true},
     "terminalId": {"label": "Terminal ID", "required": false},
     "location": {"label": "Merchant location", "required": false},
     "merchantName": {"label": "Merchant display name", "required": false}
   }'),
  ('innbucks', 'mobile_money', true, false,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": false}',
   '{
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "merchantId": {"label": "Merchant ID", "required": true}
   }'),
  ('omari', 'mobile_money', true, false,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": true}',
   '{
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "merchantCode": {"label": "Merchant code", "required": true}
   }'),
  ('visa', 'card', true, false,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": false}',
   '{
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "merchantId": {"label": "Merchant ID", "required": true}
   }'),
  ('mastercard', 'card', true, false,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": false}',
   '{
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "merchantId": {"label": "Merchant ID", "required": true}
   }'),
  ('mock', 'mock', true, false,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": false}',
   '{}')
ON CONFLICT (name) DO UPDATE SET
  provider_type = EXCLUDED.provider_type,
  capabilities = EXCLUDED.capabilities,
  config_schema = EXCLUDED.config_schema;

INSERT INTO payment_providers (name, provider_type, supports_test, supports_live, capabilities, config_schema)
VALUES
  ('zimswitch', 'card', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": false}',
   '{
     "entityId": {"label": "Entity ID (issued by acquiring bank)", "required": true},
     "accessToken": {"label": "Bearer access token", "required": true, "secret": true}
   }')
ON CONFLICT (name) DO UPDATE SET
  provider_type = EXCLUDED.provider_type,
  capabilities = EXCLUDED.capabilities,
  config_schema = EXCLUDED.config_schema;

INSERT INTO payment_providers (name, provider_type, supports_test, supports_live, capabilities, config_schema)
VALUES
  ('onemoney', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": true}',
   '{
     "clientId": {"label": "Client ID", "required": true},
     "clientSecret": {"label": "Client secret", "required": true, "secret": true},
     "merchantCode": {"label": "Merchant code", "required": true},
     "merchantNumber": {"label": "Merchant MSISDN", "required": false},
     "terminalId": {"label": "Terminal ID", "required": false},
     "notifyUrl": {"label": "Callback URL override", "required": false},
     "baseUrl": {"label": "API base URL", "required": false}
   }'),
  ('mtn-momo', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": true}',
   '{
     "subscriptionKey": {"label": "Ocp-Apim subscription key", "required": true, "secret": true},
     "apiUserId": {"label": "API user ID (UUID)", "required": true},
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "targetEnvironment": {"label": "Target environment", "required": true, "placeholder": "sandbox | mtnzambia | mtnuganda | mtnghana | ..."},
     "callbackHost": {"label": "Callback host (optional)", "required": false},
     "baseUrl": {"label": "Base URL override (optional)", "required": false}
   }'),
  ('mpesa', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": true, "createPayout": true}',
   '{
     "consumerKey": {"label": "Consumer key", "required": true, "secret": true},
     "consumerSecret": {"label": "Consumer secret", "required": true, "secret": true},
     "shortCode": {"label": "Business short code", "required": true},
     "passkey": {"label": "Lipa Na M-Pesa passkey", "required": true, "secret": true},
     "initiatorName": {"label": "Initiator name (B2C/reversal)", "required": false},
     "securityCredential": {"label": "Security credential (B2C/reversal)", "required": false, "secret": true},
     "commandId": {"label": "B2C command ID", "required": false},
     "callbackUrl": {"label": "Callback URL override", "required": false},
     "baseUrl": {"label": "Base URL override (optional)", "required": false}
   }'),
  ('opay', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": false, "createPayout": true}',
   '{
     "merchantId": {"label": "Merchant ID", "required": true},
     "publicKey": {"label": "Public key", "required": true},
     "privateKey": {"label": "Private key", "required": true, "secret": true},
     "shortName": {"label": "Merchant short name", "required": false},
     "baseUrl": {"label": "Base URL override (optional)", "required": false}
   }'),
  ('palmpay', 'mobile_money', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": false, "createPayout": true}',
   '{
     "appId": {"label": "App ID", "required": true},
     "merchantId": {"label": "Merchant ID", "required": true},
     "secretKey": {"label": "Secret key (signing)", "required": true, "secret": true},
     "baseUrl": {"label": "Base URL override (optional)", "required": false}
   }'),
  ('zelle', 'bank_transfer', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": false, "createPayout": true}',
   '{
     "baseUrl": {"label": "Partner API base URL", "required": true, "help": "Issued by your bank or Zelle aggregator"},
     "clientId": {"label": "Client ID", "required": true},
     "clientSecret": {"label": "Client secret", "required": true, "secret": true},
     "merchantId": {"label": "Merchant/payee ID", "required": false},
     "payeeAlias": {"label": "Merchant Zelle alias", "required": false}
   }'),
  ('cashapp', 'wallet', true, true,
   '{"createPayment": true, "getPayment": true, "refundPayment": true, "supportsWebhooks": true, "supportsRecurring": false, "createPayout": false}',
   '{
     "clientId": {"label": "Client ID", "required": true},
     "apiKey": {"label": "API key", "required": true, "secret": true},
     "scopeId": {"label": "Scope/brand ID", "required": false},
     "baseUrl": {"label": "Base URL override (optional)", "required": false}
   }')
ON CONFLICT (name) DO UPDATE SET
  provider_type = EXCLUDED.provider_type,
  capabilities = EXCLUDED.capabilities,
  config_schema = EXCLUDED.config_schema;

-- ============================================================
-- Seed: payment methods offered on hosted checkout
-- ============================================================

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'ecocash', 'EcoCash', '{USD,ZWG}', 0.01, true FROM payment_providers WHERE name = 'ecocash'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'innbucks', 'InnBucks', '{USD,ZWG}', 0.01, true FROM payment_providers WHERE name = 'innbucks'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'omari', 'Omari', '{USD,ZWG}', 0.01, true FROM payment_providers WHERE name = 'omari'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'onemoney', 'OneMoney', '{USD,ZWG}', 0.01, true FROM payment_providers WHERE name = 'onemoney'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'mtn-momo', 'MTN MoMo', '{ZMW,UGX,GHS,XAF,XOF,USD}', 0.01, true FROM payment_providers WHERE name = 'mtn-momo'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'mpesa', 'M-Pesa', '{KES,USD}', 0.01, true FROM payment_providers WHERE name = 'mpesa'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'opay', 'OPay', '{NGN}', 0.01, true FROM payment_providers WHERE name = 'opay'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'palmpay', 'PalmPay', '{NGN}', 0.01, true FROM payment_providers WHERE name = 'palmpay'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'zelle', 'Zelle', '{USD}', 0.01, true FROM payment_providers WHERE name = 'zelle'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'cashapp', 'Cash App Pay', '{USD}', 0.01, true FROM payment_providers WHERE name = 'cashapp'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'visa', 'Visa', '{USD}', 0.01, true FROM payment_providers WHERE name = 'visa'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'mastercard', 'Mastercard', '{USD}', 0.01, true FROM payment_providers WHERE name = 'mastercard'
ON CONFLICT (provider_id, method_code) DO NOTHING;

INSERT INTO payment_methods (provider_id, method_code, display_name, supported_currencies, min_amount, is_active)
SELECT id, 'zimswitch', 'ZimSwitch', '{USD,ZWG}', 0.01, true FROM payment_providers WHERE name = 'zimswitch'
ON CONFLICT (provider_id, method_code) DO NOTHING;

-- ============================================================
-- Row Level Security: enable on ALL tables, ZERO policies.
-- Default deny for anon/authenticated keys; all data access
-- goes through the service_role key (supabaseAdmin) which
-- bypasses RLS. Do NOT create permissive policies.
-- ============================================================
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_provider_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchant_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_mandates ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_methods ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_providers ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE payouts ENABLE ROW LEVEL SECURITY;
ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE settlement_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_endpoints ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events ENABLE ROW LEVEL SECURITY;

-- RPC lockdown: trigger function is internal-only.
REVOKE EXECUTE ON FUNCTION update_updated_at_column() FROM public;
REVOKE EXECUTE ON FUNCTION update_updated_at_column() FROM anon;
REVOKE EXECUTE ON FUNCTION update_updated_at_column() FROM authenticated;
GRANT EXECUTE ON FUNCTION update_updated_at_column() TO service_role;

