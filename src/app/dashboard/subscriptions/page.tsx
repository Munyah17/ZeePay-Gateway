'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import StatusBadge from '@/components/StatusBadge';
import DataTable from '@/components/DataTable';
import { Modal, useToast } from '@/components/ui';

interface ApiSubscription {
  id: string;
  reference: string;
  amount: number;
  currency: string;
  interval: string;
  intervalCount: number;
  status: string;
  methodCode: string;
  customerEmail?: string;
  customerPhone?: string;
  nextBillingDate?: string;
  lastBilledAt?: string;
  approvalUrl?: string;
  createdAt: string;
}

interface ChargeRow {
  id: string;
  paymentId: string | null;
  paymentStatus: string | null;
  amount: number;
  currency: string;
  status: string;
  attemptNumber: number;
  billingPeriod: string | null;
  errorMessage: string | null;
  createdAt: string;
}

const METHOD_OPTIONS = [
  { value: 'ecocash', label: 'EcoCash' },
  { value: 'innbucks', label: 'InnBucks' },
  { value: 'omari', label: 'Omari' },
  { value: 'onemoney', label: 'OneMoney' },
  { value: 'zimswitch', label: 'ZimSwitch (card)' },
];

function apiKey(): string {
  if (typeof window === 'undefined') return '';
  return localStorage.getItem('zeepay_api_key') || '';
}

function fmtDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export default function SubscriptionsPage() {
  const router = useRouter();
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [hasKey, setHasKey] = useState(false);
  const [subscriptions, setSubscriptions] = useState<ApiSubscription[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [cancelling, setCancelling] = useState<ApiSubscription | null>(null);
  const [historyFor, setHistoryFor] = useState<ApiSubscription | null>(null);
  const [charges, setCharges] = useState<ChargeRow[] | null>(null);
  const [chargesLoading, setChargesLoading] = useState(false);
  const [form, setForm] = useState({
    customerEmail: '',
    customerPhone: '',
    methodCode: 'ecocash',
    amount: '',
    currency: 'USD',
    interval: 'monthly',
    intervalCount: '1',
  });

  const load = useCallback(async () => {
    const key = apiKey();
    setHasKey(!!key);
    if (!key) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch('/api/v1/subscriptions?limit=100', {
        headers: { 'x-api-key': key },
      });
      if (!res.ok) throw new Error((await res.json()).error || 'Failed to load');
      const json = await res.json();
      setSubscriptions(json.data || []);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Failed to load subscriptions', { tone: 'danger' });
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

  const act = async (sub: ApiSubscription, action: 'pause' | 'resume' | 'cancel', reason?: string) => {
    try {
      const res = await fetch(`/api/v1/subscriptions/${sub.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey() },
        body: JSON.stringify({ action, reason }),
      });
      if (!res.ok) throw new Error((await res.json()).message || 'Action failed');
      toast(`Subscription ${action === 'cancel' ? 'cancelled' : action + 'd'}`);
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Action failed', { tone: 'danger' });
    }
  };

  const openHistory = async (sub: ApiSubscription) => {
    setHistoryFor(sub);
    setCharges(null);
    setChargesLoading(true);
    try {
      const res = await fetch(`/api/v1/subscriptions/${sub.id}/charges`, {
        headers: { 'x-api-key': apiKey() },
      });
      if (!res.ok) throw new Error('Failed to load charge history');
      const json = await res.json();
      setCharges(json.data || []);
    } catch {
      toast('Failed to load charge history', { tone: 'danger' });
      setHistoryFor(null);
    } finally {
      setChargesLoading(false);
    }
  };

  const createSubscription = async () => {
    const amount = parseFloat(form.amount);
    const intervalCount = parseInt(form.intervalCount, 10) || 1;
    if (!form.customerEmail && !form.customerPhone) {
      toast('Enter a customer email or phone', { tone: 'warning' });
      return;
    }
    if (isNaN(amount) || amount <= 0) {
      toast('Enter a valid amount', { tone: 'warning' });
      return;
    }
    try {
      const res = await fetch('/api/v1/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey() },
        body: JSON.stringify({
          merchantReference: `sub_${Date.now().toString(36)}`,
          amount,
          currency: form.currency,
          interval: form.interval,
          intervalCount,
          methodCode: form.methodCode,
          customerEmail: form.customerEmail || undefined,
          customerPhone: form.customerPhone || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || json.error || 'Create failed');
      setShowCreateModal(false);
      setForm({ customerEmail: '', customerPhone: '', methodCode: 'ecocash', amount: '', currency: 'USD', interval: 'monthly', intervalCount: '1' });
      toast(json.status === 'active' ? 'Subscription created and active' : 'Mandate sent — awaiting customer approval');
      load();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Create failed', { tone: 'danger' });
    }
  };

  const activeCount = subscriptions.filter((s) => s.status === 'active').length;
  const mrr = subscriptions
    .filter((s) => s.status === 'active')
    .reduce((sum, s) => {
      const per = s.intervalCount || 1;
      const monthly =
        s.interval === 'daily' ? (s.amount * 30) / per
        : s.interval === 'weekly' ? (s.amount * 4.33) / per
        : s.interval === 'yearly' ? s.amount / (12 * per)
        : s.amount / per;
      return sum + monthly;
    }, 0);

  const columns = [
    { key: 'reference', label: 'Reference', sortable: true },
    {
      key: 'customer',
      label: 'Customer',
      sortable: true,
      render: (_: string, row: ApiSubscription) => row.customerEmail || row.customerPhone || '—',
    },
    { key: 'methodCode', label: 'Auto-deduct via', sortable: true },
    {
      key: 'amount',
      label: 'Amount',
      sortable: true,
      render: (value: number, row: ApiSubscription) => `${row.currency} ${value.toFixed(2)}`,
    },
    {
      key: 'interval',
      label: 'Interval',
      render: (_: string, row: ApiSubscription) =>
        row.intervalCount > 1 ? `every ${row.intervalCount} ${row.interval}s` : row.interval,
    },
    { key: 'nextBillingDate', label: 'Next Billing', sortable: true, render: fmtDate },
    {
      key: 'status',
      label: 'Status',
      render: (value: string) => <StatusBadge status={value} type="default" size="sm" />,
    },
  ];

  return (
    <>
      <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-4">
        <div>
          <h2 className="h4 mb-1">Subscriptions</h2>
          <p className="text-muted mb-0">Recurring billing with auto-deduct on EcoCash, InnBucks, Omari and cards</p>
        </div>
        <button className="btn btn-primary btn-sm" onClick={() => setShowCreateModal(true)} disabled={!hasKey}>
          <i className="bi bi-plus-circle me-2"></i>
          New Subscription
        </button>
      </div>

      {!hasKey && !loading ? (
        <div className="alert alert-warning d-flex align-items-center gap-2" role="alert">
          <i className="bi bi-key fs-5"></i>
          <div>
            Live subscriptions need your API key. Add one in{' '}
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
          <div className="alert alert-success d-flex align-items-center gap-3 mb-4" role="alert">
            <i className="bi bi-lightning-charge-fill fs-4"></i>
            <div>
              <strong>Auto-deduct is live.</strong> ZeePay subscriptions debit your customers automatically on each
              billing date — including mobile money wallets that don&rsquo;t natively support recurring payments.
            </div>
          </div>

          <div className="row g-3 mb-4">
            <div className="col-md-3">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Active Subscriptions</p>
                <p className="h3 mb-0">{activeCount}</p>
              </div></div>
            </div>
            <div className="col-md-3">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Monthly Recurring Revenue</p>
                <p className="h3 mb-0 text-success">${mrr.toFixed(2)}</p>
              </div></div>
            </div>
            <div className="col-md-3">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Past Due</p>
                <p className="h3 mb-0 text-warning">{subscriptions.filter((s) => s.status === 'past_due').length}</p>
              </div></div>
            </div>
            <div className="col-md-3">
              <div className="card"><div className="card-body">
                <p className="text-muted small mb-1">Pending Approval</p>
                <p className="h3 mb-0">{subscriptions.filter((s) => s.status === 'pending').length}</p>
              </div></div>
            </div>
          </div>

          <div className="card mb-4">
            <div className="card-header">
              <h5 className="card-title mb-0">All Subscriptions</h5>
            </div>
            <div className="card-body">
              <DataTable
                columns={columns}
                data={subscriptions}
                searchable
                searchableFields={['reference', 'methodCode', 'customerEmail', 'customerPhone']}
                exportable
                exportName="subscriptions"
                filters={[
                  {
                    key: 'status',
                    label: 'All statuses',
                    options: [
                      { value: 'active', label: 'Active' },
                      { value: 'pending', label: 'Pending' },
                      { value: 'past_due', label: 'Past Due' },
                      { value: 'paused', label: 'Paused' },
                      { value: 'cancelled', label: 'Cancelled' },
                    ],
                  },
                ]}
                rowActions={(row: ApiSubscription) => (
                  <div className="d-flex gap-1 justify-content-end flex-wrap">
                    <button className="btn btn-sm btn-outline-secondary" onClick={() => openHistory(row)}>
                      History
                    </button>
                    {row.status === 'active' && (
                      <button className="btn btn-sm btn-outline-warning" onClick={() => act(row, 'pause')}>
                        Pause
                      </button>
                    )}
                    {row.status === 'paused' && (
                      <button className="btn btn-sm btn-outline-success" onClick={() => act(row, 'resume')}>
                        Resume
                      </button>
                    )}
                    {['active', 'past_due', 'paused'].includes(row.status) && (
                      <button className="btn btn-sm btn-outline-danger" onClick={() => setCancelling(row)}>
                        Cancel
                      </button>
                    )}
                    {row.status === 'pending' && row.approvalUrl && (
                      <a className="btn btn-sm btn-outline-primary" href={row.approvalUrl} target="_blank" rel="noreferrer">
                        Approval link
                      </a>
                    )}
                  </div>
                )}
              />
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <h5 className="card-title mb-0">How Auto-Deduct Works</h5>
            </div>
            <div className="card-body">
              <div className="row g-4">
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>1</span>
                    <div>
                      <h6 className="mb-1">Customer authorizes once</h6>
                      <p className="small text-muted mb-0">
                        A mandate is created via <code>POST /v1/subscriptions</code>. The customer approves it once
                        — EcoCash PIN prompt, InnBucks approval, or card 3DS.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>2</span>
                    <div>
                      <h6 className="mb-1">ZeePay debits automatically</h6>
                      <p className="small text-muted mb-0">
                        On each billing date the billing engine calls the provider&rsquo;s mandate debit —
                        no customer action needed. Works on wallets without native recurring support.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="col-md-4">
                  <div className="d-flex gap-3">
                    <span className="badge bg-primary rounded-circle p-2" style={{ width: '32px', height: '32px' }}>3</span>
                    <div>
                      <h6 className="mb-1">Smart retries on failure</h6>
                      <p className="small text-muted mb-0">
                        Failed debits retry automatically (subscription goes <em>past due</em>). You get
                        <code>subscription.charge_failed</code> webhooks for each attempt.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      ) : null}

      {/* Create subscription modal */}
      {showCreateModal && (
        <Modal open
          title="New Subscription"
          onClose={() => setShowCreateModal(false)}
          footer={
            <>
              <button className="btn btn-secondary btn-sm" onClick={() => setShowCreateModal(false)}>Cancel</button>
              <button className="btn btn-primary btn-sm" onClick={createSubscription}>Create & send mandate</button>
            </>
          }
        >
          <div className="row g-3">
            <div className="col-md-6">
              <label className="form-label small">Customer email</label>
              <input
                type="email"
                className="form-control form-control-sm"
                value={form.customerEmail}
                onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                placeholder="customer@example.com"
              />
            </div>
            <div className="col-md-6">
              <label className="form-label small">Customer phone</label>
              <input
                type="tel"
                className="form-control form-control-sm"
                value={form.customerPhone}
                onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                placeholder="+263..."
              />
            </div>
          </div>
          <div className="mb-3 mt-3">
            <label className="form-label small">Auto-deduct via</label>
            <select
              className="form-select form-select-sm"
              value={form.methodCode}
              onChange={(e) => setForm({ ...form, methodCode: e.target.value })}
            >
              {METHOD_OPTIONS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
          </div>
          <div className="row g-3">
            <div className="col-md-4">
              <label className="form-label small">Amount *</label>
              <input
                type="number"
                className="form-control form-control-sm"
                step="0.01"
                min="0.01"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small">Currency</label>
              <input
                type="text"
                className="form-control form-control-sm"
                maxLength={3}
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label small">Every N</label>
              <input
                type="number"
                className="form-control form-control-sm"
                min="1"
                value={form.intervalCount}
                onChange={(e) => setForm({ ...form, intervalCount: e.target.value })}
              />
            </div>
          </div>
          <div className="mb-3 mt-3">
            <label className="form-label small">Interval</label>
            <select
              className="form-select form-select-sm"
              value={form.interval}
              onChange={(e) => setForm({ ...form, interval: e.target.value })}
            >
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
              <option value="yearly">Yearly</option>
            </select>
          </div>
          <p className="text-muted small mt-3 mb-0">
            The customer will receive a mandate approval request. Billing starts once approved.
          </p>
        </Modal>
      )}

      {/* Charge history modal */}
      {historyFor && (
        <Modal open title={`Charge history — ${historyFor.reference}`} onClose={() => setHistoryFor(null)} size="lg"
          footer={<button className="btn btn-light btn-sm" onClick={() => setHistoryFor(null)}>Close</button>}
        >
          {chargesLoading ? (
            <div className="text-center py-4"><div className="spinner-border spinner-border-sm text-primary" /></div>
          ) : charges && charges.length > 0 ? (
            <div className="table-responsive">
              <table className="table table-sm align-middle">
                <thead className="table-light">
                  <tr>
                    <th>Date</th>
                    <th>Attempt</th>
                    <th>Amount</th>
                    <th>Charge</th>
                    <th>Payment</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {charges.map((c) => (
                    <tr key={c.id}>
                      <td className="small">{fmtDate(c.createdAt)}</td>
                      <td className="small">#{c.attemptNumber}</td>
                      <td className="small">{c.currency} {Number(c.amount).toFixed(2)}</td>
                      <td><StatusBadge status={c.status} type="default" size="sm" /></td>
                      <td className="small">{c.paymentStatus || '—'}</td>
                      <td className="small text-danger">{c.errorMessage || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-muted small mb-0">No charges recorded yet.</p>
          )}
        </Modal>
      )}

      {/* Cancel confirm */}
      {cancelling && (
        <Modal open title="Cancel subscription" onClose={() => setCancelling(null)} size="sm"
          footer={
            <>
              <button className="btn btn-light btn-sm" onClick={() => setCancelling(null)}>Keep</button>
              <button className="btn btn-danger btn-sm" onClick={async () => {
                await act(cancelling, 'cancel', 'Cancelled from dashboard');
                setCancelling(null);
              }}>Cancel subscription</button>
            </>
          }
        >
          <p className="small mb-0">{`Cancel ${cancelling.reference}? The mandate will be revoked and no further debits will occur.`}</p>
        </Modal>
      )}
    </>
  );
}
