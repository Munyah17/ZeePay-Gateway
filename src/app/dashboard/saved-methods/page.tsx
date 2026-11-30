'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import StatusBadge from '@/components/StatusBadge';
import DataTable from '@/components/DataTable';
import { Modal, useToast } from '@/components/ui';

interface SavedMethod {
  id: string;
  methodCode: string;
  provider: string;
  type: string;
  status: string;
  cardBrand?: string;
  cardLast4?: string;
  cardExpMonth?: string;
  cardExpYear?: string;
  cardHolder?: string;
  label?: string;
  isDefault: boolean;
  approvalUrl?: string;
  customerEmail?: string;
  customerPhone?: string;
  createdAt: string;
  activatedAt?: string;
}

function apiKey(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('zeepay_api_key') || '';
}

function expiry(m: SavedMethod): string {
  if (!m.cardExpMonth || !m.cardExpYear) return '—';
  return `${m.cardExpMonth.padStart(2, '0')}/${String(m.cardExpYear).slice(-2)}`;
}

export default function SavedMethodsPage() {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [hasKey, setHasKey] = useState(false);
  const [methods, setMethods] = useState<SavedMethod[]>([]);
  const [removing, setRemoving] = useState<SavedMethod | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [form, setForm] = useState({ customerName: '', email: '', phone: '', label: '' });

  const load = useCallback(async () => {
    const key = apiKey();
    setHasKey(!!key);
    if (!key) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/v1/saved-payment-methods?limit=100', {
        headers: { 'x-api-key': key },
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to load');
      const json = await res.json();
      setMethods(json.data || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load saved methods', { tone: 'danger' });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (typeof window !== 'undefined' && !localStorage.getItem('zeepay_authed')) {
      router.push('/auth/login');
      return;
    }
    // Defer so state updates happen outside the synchronous effect body
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [router, load]);

  const setDefault = async (method: SavedMethod) => {
    try {
      const res = await fetch(`/api/v1/saved-payment-methods/${method.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey() },
        body: JSON.stringify({ setAsDefault: true }),
      });
      if (!res.ok) throw new Error('Failed to set default');
      toast('Default payment method updated');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed', { tone: 'danger' });
    }
  };

  const activate = async (method: SavedMethod) => {
    try {
      const res = await fetch(`/api/v1/saved-payment-methods/${method.id}/activate`, {
        method: 'POST',
        headers: { 'x-api-key': apiKey() },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Activation failed');
      toast('Payment method activated');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Activation failed', { tone: 'danger' });
    }
  };

  const remove = async () => {
    if (!removing) return;
    try {
      const res = await fetch(`/api/v1/saved-payment-methods/${removing.id}`, {
        method: 'DELETE',
        headers: { 'x-api-key': apiKey() },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Remove failed');
      toast('Payment method removed — provider token revoked', { tone: 'info' });
      setRemoving(null);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Remove failed', { tone: 'danger' });
    }
  };

  const registerMethod = async () => {
    if (!form.email && !form.phone) {
      toast('Enter a customer email or phone', { tone: 'warning' });
      return;
    }
    try {
      const res = await fetch('/api/v1/saved-payment-methods', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey() },
        body: JSON.stringify({
          methodCode: 'zimswitch',
          type: 'card',
          customerName: form.customerName || undefined,
          customerEmail: form.email || undefined,
          customerPhone: form.phone || undefined,
          label: form.label || undefined,
          reference: `pm_${Date.now().toString(36)}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Registration failed');
      setShowRegisterModal(false);
      setForm({ customerName: '', email: '', phone: '', label: '' });
      if (json.approvalUrl) {
        toast('Tokenisation link created — send it to the customer', { tone: 'info' });
      } else {
        toast('Tokenisation request sent');
      }
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Registration failed', { tone: 'danger' });
    }
  };

  const activeCount = methods.filter((m) => m.status === 'active').length;
  const uniqueCustomers = new Set(
    methods.filter((m) => m.status === 'active').map((m) => m.customerEmail || m.customerPhone || m.id)
  ).size;

  const columns = [
    {
      key: 'customer',
      label: 'Customer',
      sortable: true,
      render: (_: string, row: SavedMethod) =>
        row.customerEmail || row.customerPhone || row.label || row.cardHolder || '—',
    },
    {
      key: 'card',
      label: 'Card',
      render: (_: string, row: SavedMethod) =>
        row.cardBrand ? `${row.cardBrand} •••• ${row.cardLast4}` : row.type,
    },
    { key: 'cardExp', label: 'Expires', sortable: true, render: (_: string, row: SavedMethod) => expiry(row) },
    { key: 'provider', label: 'Tokenised via', sortable: true },
    {
      key: 'isDefault',
      label: 'Default',
      render: (value: boolean) =>
        value ? <span className="badge bg-primary-subtle text-primary">Default</span> : '',
    },
    {
      key: 'status',
      label: 'Status',
      render: (value: string, row: SavedMethod) => (
        <span className="d-inline-flex align-items-center gap-2">
          <StatusBadge status={value} type="default" size="sm" />
          {row.approvalUrl && value === 'pending' && (
            <a href={row.approvalUrl} target="_blank" rel="noreferrer" className="small">link</a>
          )}
        </span>
      ),
    },
  ];

  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-4">
        <div>
          <h2 className="h4 mb-1">Saved Payment Methods</h2>
          <p className="text-muted mb-0">
            Tokenised cards for one-click checkout and auto-deduct — card numbers are never stored
          </p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setShowRegisterModal(true)} disabled={!hasKey}>
          <i className="bi bi-plus-circle me-2"></i>
          Tokenise a Card
        </button>
      </div>

      {!hasKey && !loading ? (
        <div className="alert alert-warning d-flex align-items-center gap-2" role="alert">
          <i className="bi bi-key fs-5"></i>
          <div>
            Tokenisation needs your API key. Add one in{' '}
            <Link href="/dashboard/settings" className="alert-link">Settings → API Keys</Link>, then reload.
          </div>
        </div>
      ) : null}

      {loading ? (
        <div className="text-center py-5">
          <div className="spinner-border text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
        </div>
      ) : hasKey ? (
        <>
          <div className="alert alert-info d-flex align-items-center gap-3 mb-4" role="alert">
            <i className="bi bi-shield-lock-fill fs-4"></i>
            <div>
              <strong>Tokenisation is live.</strong> Customers authorise their card once on the
              ZimSwitch-hosted widget; ZeePay stores only the token — never the card number or CVV.
              Saved methods power one-click checkout and subscription auto-deduct.
            </div>
          </div>

          <div className="row g-3 mb-4">
            <div className="col-md-4">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Active Tokens</p>
                <p className="h3 mb-0">{activeCount}</p>
              </div></div>
            </div>
            <div className="col-md-4">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Customers with Saved Cards</p>
                <p className="h3 mb-0">{uniqueCustomers}</p>
              </div></div>
            </div>
            <div className="col-md-4">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Pending Tokenisation</p>
                <p className="h3 mb-0 text-warning">{methods.filter((m) => m.status === 'pending').length}</p>
              </div></div>
            </div>
          </div>

          <div className="card mb-4">
            <div className="card-header">
              <h5 className="card-title mb-0">All Saved Payment Methods</h5>
            </div>
            <div className="card-body">
              <DataTable
                columns={columns}
                data={methods}
                searchable
                searchableFields={['customerEmail', 'customerPhone', 'cardBrand', 'cardLast4', 'label']}
                exportable
                exportName="saved-payment-methods"
                filters={[
                  {
                    key: 'status',
                    label: 'All statuses',
                    options: [
                      { value: 'active', label: 'Active' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'revoked', label: 'Revoked' },
                    ],
                  },
                ]}
                rowActions={(row: SavedMethod) => (
                  <div className="d-flex gap-1 justify-content-end flex-wrap">
                    {row.status === 'active' && !row.isDefault && (
                      <button className="btn btn-sm btn-outline-primary" onClick={() => setDefault(row)}>
                        Set default
                      </button>
                    )}
                    {row.status === 'pending' && (
                      <button className="btn btn-sm btn-outline-success" onClick={() => activate(row)}>
                        Activate
                      </button>
                    )}
                    {row.status !== 'revoked' && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => setRemoving(row)}>
                        Remove
                      </button>
                    )}
                  </div>
                )}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h5 className="card-title mb-0">How Tokenisation Works</h5>
            </div>
            <div className="card-body">
              <div className="row g-4">
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>1</span>
                    <div>
                      <h6 className="mb-1">Customer saves card once</h6>
                      <p className="small text-muted mb-0">
                        <code>POST /v1/saved-payment-methods</code> returns a hosted tokenisation
                        widget URL. Card data is entered at ZimSwitch — never on your servers.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>2</span>
                    <div>
                      <h6 className="mb-1">Token is stored, not the card</h6>
                      <p className="small text-muted mb-0">
                        ZeePay stores the provider token + brand/last4 for display. You get a
                        <code>payment_method.activated</code> webhook when it is ready.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>3</span>
                    <div>
                      <h6 className="mb-1">Charge in one click</h6>
                      <p className="small text-muted mb-0">
                        Pass <code>savedPaymentMethodId</code> to <code>POST /v1/payments</code> —
                        the card is charged instantly, or to <code>/v1/subscriptions</code> for auto-deduct.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Register card modal */}
      {showRegisterModal && (
        <Modal open
          title="Tokenise a Card"
          onClose={() => setShowRegisterModal(false)}
          footer={
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowRegisterModal(false)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={registerMethod}>Send tokenisation request</button>
            </>
          }
        >
          <div className="mb-3">
            <label className="form-label small">Customer name</label>
            <input
              type="text"
              className="form-control form-control-sm"
              value={form.customerName}
              onChange={(e) => setForm({ ...form, customerName: e.target.value })}
            />
          </div>
          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label small">Customer email</label>
              <input
                type="email"
                className="form-control form-control-sm"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
            </div>
            <div className="col-md-6">
              <label className="form-label small">Customer phone</label>
              <input
                type="tel"
                className="form-control form-control-sm"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>
          <div className="mb-3 mt-3">
            <label className="form-label small">Label (optional)</label>
            <input
              type="text"
              className="form-control form-control-sm"
              placeholder="e.g. Primary card"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
            />
          </div>
          <p className="text-muted small mt-3 mb-0">
            The customer receives a secure link to confirm card ownership on the ZimSwitch-hosted
            widget. Only the provider token is stored — ZeePay never sees the full card number.
          </p>
        </Modal>
      )}

      {/* Remove confirm */}
      {removing && (
        <Modal open title="Remove payment method" onClose={() => setRemoving(null)} size="sm"
          footer={
            <>
              <button className="btn btn-light btn-sm" onClick={() => setRemoving(null)}>Keep</button>
              <button className="btn btn-danger btn-sm" onClick={remove}>Remove method</button>
            </>
          }
        >
          <p className="small mb-0">
            {`Remove ${removing.cardBrand ? `${removing.cardBrand} •••• ${removing.cardLast4}` : removing.type} for ${removing.customerEmail || removing.customerPhone || 'this customer'}? The provider token will be revoked — active subscriptions using it will fail.`}
          </p>
        </Modal>
      )}
    </>
  );
}
