import React, { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Globe,
  ShieldCheck,
  Plus,
  Link2,
  ExternalLink,
  RefreshCw,
  Trash2,
  Edit3,
  KeyRound,
  AlertCircle,
  Wifi,
  Clock,
  Activity,
  X,
  Copy,
  Check,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, formatBritishDateTime, formatRelativeTime, SURREY_OAK_PROFILE_ID } from '../lib/api';
import type {
  AccountDiagnosticReport,
  BusinessProfile,
  NextdoorAccount,
  ServiceItem,
  TeamMember,
} from '../types';
import { AccountStatusIndicator, getAccountStatusMeta } from './AccountStatusIndicator';

interface AccountsIntegrationsViewProps {
  mode: 'accounts' | 'integrations' | 'settings';
  profiles: BusinessProfile[];
  accounts: NextdoorAccount[];
  currentUser: TeamMember;
  isDark: boolean;
  connectWizardSignal?: number;
  onToggleTheme: () => void;
  onRefresh: () => Promise<void>;
}

const LOGO_OPTIONS = [
  { label: 'Surrey OAK Emblem', url: '/src/assets/images/surrey_oak_logo_1796382768769.jpg' },
  { label: 'Porcelain Patio Showcase', url: '/src/assets/images/surrey_oak_porcelain_patio_1796382778337.jpg' },
  { label: 'Garden Design Showcase', url: '/src/assets/images/surrey_oak_garden_design_1796382769506.jpg' },
];

export function AccountsIntegrationsView({
  mode,
  profiles,
  accounts,
  currentUser,
  isDark,
  connectWizardSignal = 0,
  onToggleTheme,
  onRefresh,
}: AccountsIntegrationsViewProps) {
  const activeProfile = profiles.find((p) => p.isActive) ?? profiles[0] ?? null;
  const [editingProfile, setEditingProfile] = useState<BusinessProfile | null>(activeProfile);
  const [serviceAreasText, setServiceAreasText] = useState(activeProfile?.serviceAreas.join(', ') ?? '');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Connect / Edit Nextdoor Account Wizard state
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editingAccount, setEditingAccount] = useState<NextdoorAccount | null>(null);
  const [accProfileId, setAccProfileId] = useState(activeProfile?.id ?? SURREY_OAK_PROFILE_ID);
  const [accName, setAccName] = useState('');
  const [accPageUrl, setAccPageUrl] = useState('');
  const [accNeighbourhood, setAccNeighbourhood] = useState('');
  const [accCity, setAccCity] = useState('Camberley');
  const [accPostcode, setAccPostcode] = useState('GU16 7ER');
  const [accConnType, setAccConnType] = useState<'assisted_publishing_queue' | 'official_partner_api'>(
    'assisted_publishing_queue'
  );
  const [accEndpoint, setAccEndpoint] = useState('');
  const [accPartnerToken, setAccPartnerToken] = useState('');
  const [accLimit, setAccLimit] = useState(2);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [savingAccount, setSavingAccount] = useState(false);
  const [accNameEdited, setAccNameEdited] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'needs_reauth' | 'connection_failed' | 'paused'>('all');

  // Diagnostic Log Modal state
  const [diagnosticAccount, setDiagnosticAccount] = useState<NextdoorAccount | null>(null);
  const [diagnosticReport, setDiagnosticReport] = useState<AccountDiagnosticReport | null>(null);
  const [diagnosticLoading, setDiagnosticLoading] = useState(false);
  const [diagnosticError, setDiagnosticError] = useState<string | null>(null);
  const [diagnosticTesting, setDiagnosticTesting] = useState(false);
  const [diagnosticCopied, setDiagnosticCopied] = useState(false);

  // Keep profile editor synchronised whenever active profile or list updates
  useEffect(() => {
    if (!profiles.length) return;
    setEditingProfile((prev) => {
      const target = (prev && profiles.find((p) => p.id === prev.id)) || activeProfile || profiles[0];
      if (target) {
        setServiceAreasText(target.serviceAreas.join(', '));
      }
      return target ?? null;
    });
  }, [profiles, activeProfile?.id]);

  // Open Connect Nextdoor Account wizard when triggered from header CTA
  useEffect(() => {
    if (connectWizardSignal > 0) {
      openConnectModal();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectWizardSignal]);

  function openConnectModal(existing?: NextdoorAccount) {
    setTestResult(null);
    if (existing) {
      setEditingAccount(existing);
      setAccNameEdited(true);
      setAccProfileId(existing.businessProfileId);
      setAccName(existing.accountName);
      setAccPageUrl(existing.pageUrl || '');
      setAccNeighbourhood(existing.neighbourhood);
      setAccCity(existing.city);
      setAccPostcode(existing.postcode);
      setAccConnType(existing.connectionType);
      setAccEndpoint(existing.apiEndpoint || '');
      setAccPartnerToken('');
      setAccLimit(existing.dailyPostLimit);
    } else {
      const targetProf = activeProfile ?? profiles[0] ?? null;
      setEditingAccount(null);
      setAccNameEdited(false);
      setAccProfileId(targetProf?.id ?? SURREY_OAK_PROFILE_ID);
      setAccName(targetProf ? `${targetProf.name}` : 'Surrey OAK Landscapes');
      setAccPageUrl(targetProf?.socialLinks.nextdoor ?? '');
      setAccNeighbourhood('');
      setAccCity(targetProf?.serviceAreas[0] ?? 'Camberley');
      setAccPostcode('GU16 7ER');
      setAccConnType('assisted_publishing_queue');
      setAccEndpoint('');
      setAccPartnerToken('');
      setAccLimit(2);
    }
    setShowAccountModal(true);
  }

  async function handleTestConnection() {
    setTestingConn(true);
    setTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/nextdoor-accounts/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          accountId: editingAccount?.id,
          persist: false,
          connectionType: accConnType,
          pageUrl: accPageUrl,
          apiEndpoint: accEndpoint,
          partnerToken: accPartnerToken || undefined,
        }),
      });
      setTestResult({ ok: true, message: res.message });
    } catch (err) {
      setTestResult({ ok: false, message: err instanceof Error ? err.message : 'Connection verification failed' });
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSaveNextdoorAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingAccount(true);
    setFeedback(null);
    try {
      const payload = {
        businessProfileId: accProfileId,
        accountName: accName,
        pageUrl: accPageUrl,
        neighbourhood: accNeighbourhood,
        city: accCity,
        postcode: accPostcode,
        connectionType: accConnType,
        apiEndpoint: accConnType === 'official_partner_api' ? accEndpoint : '',
        partnerToken: accConnType === 'official_partner_api' && accPartnerToken.trim() ? accPartnerToken.trim() : undefined,
        dailyPostLimit: accLimit,
        status: accConnType === 'official_partner_api' ? 'connected' : 'assisted_mode',
      };

      let saved: NextdoorAccount;
      if (editingAccount) {
        saved = await apiFetch<NextdoorAccount>(`/api/nextdoor-accounts/${editingAccount.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        saved = await apiFetch<NextdoorAccount>('/api/nextdoor-accounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }

      setShowAccountModal(false);
      await onRefresh();

      if (saved.status === 'needs_reauth' || saved.status === 'connection_failed') {
        setFeedback({
          type: 'error',
          message: `Saved "${saved.accountName}", but verification reported an issue: ${saved.healthMessage || getAccountStatusMeta(saved).label}`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: editingAccount
            ? `Updated and verified Nextdoor connection "${saved.accountName}".`
            : `Connected and verified Nextdoor account "${saved.accountName}".`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to save Nextdoor account' });
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleQuickTestAccount(acc: NextdoorAccount) {
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>('/api/nextdoor-accounts/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          accountId: acc.id,
          connectionType: acc.connectionType,
          pageUrl: acc.pageUrl,
          apiEndpoint: acc.apiEndpoint,
        }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `${acc.accountName}: ${res.message}` });
    } catch (err) {
      await onRefresh();
      setFeedback({
        type: 'error',
        message: `${acc.accountName}: ${err instanceof Error ? err.message : 'Test failed'}`,
      });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function handleSyncAccount(acc: NextdoorAccount) {
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      const updated = await apiFetch<NextdoorAccount>(`/api/nextdoor-accounts/${acc.id}/sync`, { method: 'POST' });
      await onRefresh();
      if (updated.status === 'needs_reauth' || updated.status === 'connection_failed') {
        setFeedback({
          type: 'error',
          message: `${updated.accountName}: ${updated.healthMessage || 'Connection verification failed during sync.'}`,
        });
      } else {
        setFeedback({ type: 'success', message: `Synchronised "${acc.accountName}" with Nextdoor settings.` });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Sync failed' });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function loadAccountDiagnostics(accountId: string) {
    setDiagnosticLoading(true);
    setDiagnosticError(null);
    try {
      const report = await apiFetch<AccountDiagnosticReport>(`/api/nextdoor-accounts/${accountId}/diagnostics`);
      setDiagnosticReport(report);
      setDiagnosticAccount(report.account);
    } catch (err) {
      setDiagnosticError(err instanceof Error ? err.message : 'Failed to load diagnostic logs');
    } finally {
      setDiagnosticLoading(false);
    }
  }

  function openDiagnosticModal(acc: NextdoorAccount) {
    setDiagnosticAccount(acc);
    setDiagnosticReport(null);
    setDiagnosticCopied(false);
    void loadAccountDiagnostics(acc.id);
  }

  async function handleRunDiagnosticTest() {
    if (!diagnosticAccount) return;
    setDiagnosticTesting(true);
    setDiagnosticError(null);
    try {
      await apiFetch<{ ok: boolean; message: string }>('/api/nextdoor-accounts/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          accountId: diagnosticAccount.id,
          connectionType: diagnosticAccount.connectionType,
          pageUrl: diagnosticAccount.pageUrl,
          apiEndpoint: diagnosticAccount.apiEndpoint,
        }),
      });
    } catch {
      // Failure persists updated health_message & diagnostic log on server; reload diagnostics below
    } finally {
      await loadAccountDiagnostics(diagnosticAccount.id);
      await onRefresh();
      setDiagnosticTesting(false);
    }
  }

  async function handleCopyDiagnostics() {
    const activeAcc = diagnosticReport?.account ?? diagnosticAccount;
    if (!activeAcc) return;
    const lines = [
      `Surrey OAK Landscapes Nextdoor Account Diagnostics`,
      `Account: ${activeAcc.accountName} (${activeAcc.neighbourhood}, ${activeAcc.postcode})`,
      `Mode: ${activeAcc.connectionType === 'official_partner_api' ? 'Official Partner API' : 'Assisted Publishing Page'}`,
      `Status: ${getAccountStatusMeta(activeAcc).label}`,
      `Last Synced: ${formatBritishDateTime(activeAcc.lastSyncedAt)} (${activeAcc.lastSyncedAt})`,
      activeAcc.healthMessage ? `Health Detail: ${activeAcc.healthMessage}` : '',
      '',
      'Preflight Checks:',
      ...(diagnosticReport?.checks.map((c) => `- [${c.status.toUpperCase()}] ${c.label}: ${c.detail}`) ?? []),
      '',
      'Recent Diagnostic Events:',
      ...(diagnosticReport?.logs.slice(0, 12).map(
        (l) => `- ${formatBritishDateTime(l.createdAt)} | ${l.status.toUpperCase()} | ${l.action} — ${l.details}`
      ) ?? ['No recorded events']),
    ].filter((line) => line !== undefined);
    const copied = await copyTextToClipboard(lines.join('\n'));
    if (copied) {
      setDiagnosticCopied(true);
      setTimeout(() => setDiagnosticCopied(false), 2000);
    }
  }

  async function handleToggleAccountStatus(acc: NextdoorAccount) {
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      const requestedStatus =
        acc.status === 'paused'
          ? acc.connectionType === 'official_partner_api'
            ? 'connected'
            : 'assisted_mode'
          : 'paused';
      const updated = await apiFetch<NextdoorAccount>(`/api/nextdoor-accounts/${acc.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: requestedStatus }),
      });
      await onRefresh();
      if (updated.status === 'needs_reauth' || updated.status === 'connection_failed') {
        setFeedback({
          type: 'error',
          message: `${updated.accountName}: ${updated.healthMessage || 'Verification failed when resuming.'}`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: updated.status === 'paused' ? `Paused "${acc.accountName}".` : `Resumed "${acc.accountName}".`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update account status' });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function handleDeleteAccount(acc: NextdoorAccount) {
    setBusyAccountId(acc.id);
    setFeedback(null);
    try {
      await apiFetch(`/api/nextdoor-accounts/${acc.id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback({ type: 'success', message: `Disconnected "${acc.accountName}".` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Failed to disconnect account' });
    } finally {
      setBusyAccountId(null);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProfile) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/business-profiles/${editingProfile.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editingProfile,
          serviceAreas: serviceAreasText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `Saved profile changes for ${editingProfile.name}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Save failed' });
    }
  }

  function addServiceRow() {
    if (!editingProfile) return;
    const nextService: ServiceItem = {
      id: `srv-${Date.now().toString(36)}`,
      name: '',
      description: '',
      priceRange: '',
      duration: '',
    };
    setEditingProfile({ ...editingProfile, services: [...editingProfile.services, nextService] });
  }

  function updateServiceRow(idx: number, patch: Partial<ServiceItem>) {
    if (!editingProfile) return;
    const updated = editingProfile.services.map((s, i) => (i === idx ? { ...s, ...patch } : s));
    setEditingProfile({ ...editingProfile, services: updated });
  }

  function removeServiceRow(idx: number) {
    if (!editingProfile) return;
    setEditingProfile({
      ...editingProfile,
      services: editingProfile.services.filter((_, i) => i !== idx),
    });
  }

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {(mode === 'accounts' || mode === 'integrations') && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                {mode === 'accounts'
                  ? 'Connected Nextdoor Neighbourhood Accounts'
                  : 'Authorised Integrations & Publishing Workflows'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Connect your Nextdoor Business Pages via official Partner API credentials or compliant Assisted Approval &amp; Copy workflows.
              </p>
            </div>
            {currentUser.permissions.canEditProfile && (
              <button
                onClick={() => openConnectModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
              >
                <Link2 className="w-4 h-4" />
                <span>Connect Nextdoor Account</span>
              </button>
            )}
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong className="text-slate-900 dark:text-white">Platform Policy Safeguard:</strong> Surrey OAK Landscapes connects exclusively via authorised Nextdoor Partner API tokens or verified Nextdoor Business Page URLs for human-approved Assisted Publishing. Unauthorised scraping, password harvesting, and CAPTCHA bypassing are blocked by design.
            </div>
          </div>

          {accounts.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                No Nextdoor Accounts Connected for This Profile
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Connect your Nextdoor Business Page URL or Partner API credentials to publish scheduled posts and monitor neighbourhood discussions.
              </p>
              {currentUser.permissions.canEditProfile && (
                <button
                  onClick={() => openConnectModal()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg"
                >
                  <Link2 className="w-4 h-4" />
                  <span>Connect Your First Nextdoor Account</span>
                </button>
              )}
            </div>
          ) : (() => {
            const activeCount = accounts.filter((a) => a.status === 'connected' || a.status === 'assisted_mode').length;
            const reauthCount = accounts.filter((a) => a.status === 'needs_reauth').length;
            const failedCount = accounts.filter((a) => a.status === 'connection_failed').length;
            const pausedCount = accounts.filter((a) => a.status === 'paused').length;
            const filteredAccounts = accounts.filter((a) => {
              if (statusFilter === 'active') return a.status === 'connected' || a.status === 'assisted_mode';
              if (statusFilter === 'needs_reauth') return a.status === 'needs_reauth';
              if (statusFilter === 'connection_failed') return a.status === 'connection_failed';
              if (statusFilter === 'paused') return a.status === 'paused';
              return true;
            });

            return (
              <div className="space-y-4">
                {/* Account Health Filter & Summary Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('all')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        statusFilter === 'all'
                          ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      All ({accounts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('active')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        statusFilter === 'active'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-500" />
                      <span>Active ({activeCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('needs_reauth')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        statusFilter === 'needs_reauth'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400" />
                      <span>Needs Re-auth ({reauthCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('connection_failed')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        statusFilter === 'connection_failed'
                          ? 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-red-600 dark:bg-red-500" />
                      <span>Connection Failed ({failedCount})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setStatusFilter('paused')}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                        statusFilter === 'paused'
                          ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400" />
                      <span>Paused ({pausedCount})</span>
                    </button>
                  </div>

                  {(reauthCount > 0 || failedCount > 0) && (
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-400">
                      {failedCount > 0
                        ? `${failedCount} account(s) failed connection check`
                        : `${reauthCount} account(s) require re-authentication`}
                    </span>
                  )}
                </div>

                {filteredAccounts.length === 0 ? (
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    No Nextdoor accounts match this health filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {filteredAccounts.map((acc) => {
                      const isBusy = busyAccountId === acc.id;
                      const meta = getAccountStatusMeta(acc);
                      return (
                        <div
                          key={acc.id}
                          className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-3 ${meta.cardBorderClass}`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                                <AccountStatusIndicator account={acc} />
                                <span aria-hidden="true">·</span>
                                <span>
                                  {acc.neighbourhood} · {acc.city} ({acc.postcode})
                                </span>
                              </div>
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-white mt-1 truncate">
                                {acc.accountName}
                              </h3>
                              <div
                                title={new Date(acc.lastSyncedAt).toLocaleString('en-GB')}
                                className="mt-1 inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                              >
                                <Clock className="w-3 h-3 shrink-0" />
                                <span>
                                  Last Synced: {formatBritishDateTime(acc.lastSyncedAt)} ({formatRelativeTime(acc.lastSyncedAt)})
                                </span>
                              </div>
                            </div>

                            {currentUser.permissions.canEditProfile && (
                              <div className="flex items-center gap-1.5 shrink-0">
                                {acc.status === 'needs_reauth' && (
                                  <button
                                    onClick={() => openConnectModal(acc)}
                                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white"
                                  >
                                    Re-authenticate
                                  </button>
                                )}
                                {acc.status === 'connection_failed' && (
                                  <button
                                    onClick={() => handleQuickTestAccount(acc)}
                                    disabled={isBusy}
                                    className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-red-600 hover:bg-red-700 text-white disabled:opacity-50"
                                  >
                                    Retry Test
                                  </button>
                                )}
                                <button
                                  onClick={() => handleToggleAccountStatus(acc)}
                                  className="px-3 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  {acc.status === 'paused' ? 'Resume' : 'Pause'}
                                </button>
                              </div>
                            )}
                          </div>

                          {acc.healthMessage && !meta.isHealthy && (
                            <div
                              className={`flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                                meta.tone === 'red'
                                  ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                                  : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                              }`}
                            >
                              <div className="flex items-start gap-2 min-w-0">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                                <span>{acc.healthMessage}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => openDiagnosticModal(acc)}
                                className="shrink-0 font-semibold underline underline-offset-2 hover:opacity-80"
                              >
                                Troubleshoot
                              </button>
                            </div>
                          )}

                          <p className="text-xs text-slate-600 dark:text-slate-400">{acc.complianceNotes}</p>

                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                            <span>
                              Mode:{' '}
                              <strong className="text-slate-700 dark:text-slate-300">
                                {acc.connectionType === 'official_partner_api' ? 'Partner API' : 'Assisted Page'}
                              </strong>
                            </span>
                            {acc.hasPartnerToken && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                <KeyRound className="w-3 h-3" />
                                {acc.maskedToken}
                              </span>
                            )}
                            {acc.pageUrl && (
                              <a
                                href={acc.pageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                              >
                                <span>Open Page</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                              Daily Cap: {acc.postsToday}/{acc.dailyPostLimit} posts
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openDiagnosticModal(acc)}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border transition-colors ${
                                  acc.status === 'connection_failed'
                                    ? 'border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
                                    : acc.status === 'needs_reauth'
                                      ? 'border-amber-300 dark:border-amber-900 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Activity className="w-3 h-3" />
                                <span>Diagnostic Log</span>
                              </button>

                              {currentUser.permissions.canEditProfile && (
                                <>
                                  <button
                                    onClick={() => handleQuickTestAccount(acc)}
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    <Wifi className="w-3 h-3" />
                                    <span>Test</span>
                                  </button>
                                  <button
                                    onClick={() => handleSyncAccount(acc)}
                                    disabled={isBusy}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                                  >
                                    <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                                    <span>Sync</span>
                                  </button>
                                  <button
                                    onClick={() => openConnectModal(acc)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Edit</span>
                                  </button>
                                  <button
                                    onClick={() => handleDeleteAccount(acc)}
                                    disabled={isBusy}
                                    title="Disconnect account"
                                    className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {mode === 'integrations' && (() => {
            const activeCount = accounts.filter((a) => a.status === 'connected' || a.status === 'assisted_mode').length;
            const reauthCount = accounts.filter((a) => a.status === 'needs_reauth').length;
            const failedCount = accounts.filter((a) => a.status === 'connection_failed').length;
            return (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Globe className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Connected AI &amp; Automation Services</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  <div className="py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Gemini Content &amp; Relevance Engine
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Server-side British-English generation, anti-duplication &amp; sentiment triage
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-500" />
                      <span>Active on Server</span>
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        SQLite Persistent Storage &amp; Background Worker
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Idempotent 15-second job scheduler with retry limits and quiet-hour enforcement
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                      <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-500" />
                      <span>Active</span>
                    </span>
                  </div>
                  <div className="py-3 flex items-center justify-between gap-4">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        Nextdoor Publishing Endpoints ({accounts.length} configured)
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Encrypted server-side Bearer token storage for Partner API + Assisted Page workflow
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 shrink-0 font-medium">
                      {activeCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-emerald-600 dark:bg-emerald-500" />
                          <span>{activeCount} Active</span>
                        </span>
                      )}
                      {reauthCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400" />
                          <span>{reauthCount} Needs Re-auth</span>
                        </span>
                      )}
                      {failedCount > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400">
                          <span aria-hidden="true" className="w-2 h-2 rounded-full bg-red-600 dark:bg-red-500" />
                          <span>{failedCount} Failed</span>
                        </span>
                      )}
                      {accounts.length === 0 && (
                        <div className="flex items-center gap-3">
                          <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
                            <span aria-hidden="true" className="w-2 h-2 rounded-full bg-amber-500 dark:bg-amber-400" />
                            <span>No Accounts</span>
                          </span>
                          {currentUser.permissions.canEditProfile && (
                            <button
                              type="button"
                              onClick={() => openConnectModal()}
                              className="text-emerald-700 dark:text-emerald-400 hover:underline font-semibold"
                            >
                              Connect Account
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {mode === 'settings' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Surrey OAK Landscapes Profile &amp; General Settings
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage official Surrey OAK Landscapes contact details, approved services, social links, and appearance preferences.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onToggleTheme}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
              >
                Switch to {isDark ? 'Light' : 'Dark'} Mode
              </button>
            </div>
          </div>

          {/* Business Profile Editor */}
          {editingProfile && (
            <form
              onSubmit={handleSaveProfile}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6"
            >
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Building2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                <span>Editing Profile: {editingProfile.name}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Name
                  </label>
                  <input
                    type="text"
                    value={editingProfile.name}
                    onChange={(e) => setEditingProfile({ ...editingProfile, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Category
                  </label>
                  <input
                    type="text"
                    value={editingProfile.category}
                    onChange={(e) => setEditingProfile({ ...editingProfile, category: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Contact Number
                  </label>
                  <input
                    type="text"
                    value={editingProfile.phone}
                    onChange={(e) => setEditingProfile({ ...editingProfile, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Email
                  </label>
                  <input
                    type="email"
                    value={editingProfile.email}
                    onChange={(e) => setEditingProfile({ ...editingProfile, email: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Website
                  </label>
                  <input
                    type="url"
                    value={editingProfile.website}
                    onChange={(e) => setEditingProfile({ ...editingProfile, website: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Opening Hours
                  </label>
                  <input
                    type="text"
                    value={editingProfile.openingHours}
                    onChange={(e) => setEditingProfile({ ...editingProfile, openingHours: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Brand Logo Preset
                  </label>
                  <select
                    value={editingProfile.logoUrl}
                    onChange={(e) => setEditingProfile({ ...editingProfile, logoUrl: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {LOGO_OPTIONS.map((opt) => (
                      <option key={opt.url} value={opt.url}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Service Areas (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={serviceAreasText}
                    onChange={(e) => setServiceAreasText(e.target.value)}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Business Description
                </label>
                <textarea
                  rows={3}
                  value={editingProfile.description}
                  onChange={(e) => setEditingProfile({ ...editingProfile, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Approved Pricing Information (Used strictly by AI Reply Management)
                </label>
                <textarea
                  rows={3}
                  value={editingProfile.pricingInfo}
                  onChange={(e) => setEditingProfile({ ...editingProfile, pricingInfo: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {/* Services Catalogue Editor */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    Services &amp; Approved Estimates ({editingProfile.services.length})
                  </span>
                  {currentUser.permissions.canEditProfile && (
                    <button
                      type="button"
                      onClick={addServiceRow}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Service</span>
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {editingProfile.services.map((srv, idx) => (
                    <div
                      key={srv.id}
                      className="grid grid-cols-1 md:grid-cols-12 gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50"
                    >
                      <input
                        type="text"
                        placeholder="Service name"
                        value={srv.name}
                        onChange={(e) => updateServiceRow(idx, { name: e.target.value })}
                        className="md:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Price range (e.g. £95 – £180)"
                        value={srv.priceRange}
                        onChange={(e) => updateServiceRow(idx, { priceRange: e.target.value })}
                        className="md:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Duration (e.g. 2–4 hours)"
                        value={srv.duration ?? ''}
                        onChange={(e) => updateServiceRow(idx, { duration: e.target.value })}
                        className="md:col-span-2 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        placeholder="Description"
                        value={srv.description}
                        onChange={(e) => updateServiceRow(idx, { description: e.target.value })}
                        className="md:col-span-3 px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <div className="md:col-span-1 flex items-center justify-end">
                        <button
                          type="button"
                          onClick={() => removeServiceRow(idx)}
                          className="p-1.5 text-slate-400 hover:text-red-600"
                          title="Remove service"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Social Links Editor */}
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <span className="block text-xs font-semibold text-slate-900 dark:text-white">
                  Verified Social &amp; Business Links
                </span>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    type="url"
                    placeholder="Nextdoor Business Page URL (https://nextdoor.co.uk/pages/...)"
                    value={editingProfile.socialLinks.nextdoor ?? ''}
                    onChange={(e) =>
                      setEditingProfile({
                        ...editingProfile,
                        socialLinks: { ...editingProfile.socialLinks, nextdoor: e.target.value },
                      })
                    }
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="url"
                    placeholder="Instagram URL"
                    value={editingProfile.socialLinks.instagram ?? ''}
                    onChange={(e) =>
                      setEditingProfile({
                        ...editingProfile,
                        socialLinks: { ...editingProfile.socialLinks, instagram: e.target.value },
                      })
                    }
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="url"
                    placeholder="Facebook URL"
                    value={editingProfile.socialLinks.facebook ?? ''}
                    onChange={(e) =>
                      setEditingProfile({
                        ...editingProfile,
                        socialLinks: { ...editingProfile.socialLinks, facebook: e.target.value },
                      })
                    }
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="url"
                    placeholder="LinkedIn URL"
                    value={editingProfile.socialLinks.linkedin ?? ''}
                    onChange={(e) =>
                      setEditingProfile({
                        ...editingProfile,
                        socialLinks: { ...editingProfile.socialLinks, linkedin: e.target.value },
                      })
                    }
                    className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              {currentUser.permissions.canEditProfile && (
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    Save Business Profile
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      )}

      {/* Connect / Edit Nextdoor Account Wizard Modal */}
      {showAccountModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNextdoorAccount}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[92vh] overflow-y-auto"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingAccount ? 'Edit Nextdoor Connection' : 'Connect Nextdoor Account'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Link a Nextdoor Business Page or authorised Partner API endpoint to automate scheduling and neighbourhood tracking.
              </p>
            </div>

            <div className="px-3 py-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-300 font-medium">
              Business Workspace: {activeProfile?.name ?? 'Surrey OAK Landscapes'}
            </div>

            {/* Connection Type Cards */}
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Connection Method
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setAccConnType('assisted_publishing_queue');
                    setTestResult(null);
                  }}
                  className={`text-left p-3 rounded-lg border transition-colors ${
                    accConnType === 'assisted_publishing_queue'
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Nextdoor Business Page
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Connect page URL for Assisted Approval &amp; One-Click Copy publishing.
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAccConnType('official_partner_api');
                    setTestResult(null);
                  }}
                  className={`text-left p-3 rounded-lg border transition-colors ${
                    accConnType === 'official_partner_api'
                      ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Official Partner API
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Direct HTTPS webhook / Partner API publishing with Bearer token.
                  </div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Account Display Name
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Surrey OAK Landscapes — Camberley"
                value={accName}
                onChange={(e) => {
                  setAccNameEdited(true);
                  setAccName(e.target.value);
                }}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Nextdoor Business Page URL
              </label>
              <input
                type="url"
                required={accConnType === 'assisted_publishing_queue'}
                placeholder="https://nextdoor.co.uk/pages/surrey-oak-landscapes/"
                value={accPageUrl}
                onChange={(e) => setAccPageUrl(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Neighbourhood
                </label>
                <input
                  type="text"
                  required
                  placeholder="Camberley"
                  value={accNeighbourhood}
                  onChange={(e) => {
                    const nextHood = e.target.value;
                    setAccNeighbourhood(nextHood);
                    if (!editingAccount && !accNameEdited) {
                      const prof = profiles.find((p) => p.id === accProfileId);
                      setAccName(
                        prof
                          ? nextHood.trim()
                            ? `${prof.name} — ${nextHood.trim()}`
                            : prof.name
                          : nextHood
                      );
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  City / Borough
                </label>
                <input
                  type="text"
                  placeholder="Camberley"
                  value={accCity}
                  onChange={(e) => setAccCity(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Postcode
                </label>
                <input
                  type="text"
                  placeholder="GU16 7ER"
                  value={accPostcode}
                  onChange={(e) => setAccPostcode(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {accConnType === 'official_partner_api' && (
              <div className="space-y-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Partner API Endpoint URL
                  </label>
                  <input
                    type="url"
                    required
                    placeholder="https://api.nextdoor.com/partner/v1/posts"
                    value={accEndpoint}
                    onChange={(e) => setAccEndpoint(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Partner API Bearer Token {editingAccount?.hasPartnerToken ? `(Saved: ${editingAccount.maskedToken})` : ''}
                  </label>
                  <input
                    type="password"
                    placeholder={
                      editingAccount?.hasPartnerToken
                        ? 'Leave blank to keep existing token'
                        : 'Paste server-side Partner API token'
                    }
                    value={accPartnerToken}
                    onChange={(e) => setAccPartnerToken(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="w-36">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Daily Post Cap
                </label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={accLimit}
                  onChange={(e) => setAccLimit(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>

              <button
                type="button"
                onClick={handleTestConnection}
                disabled={testingConn}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>{testingConn ? 'Testing...' : 'Test Connection'}</span>
              </button>
            </div>

            {testResult && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                  testResult.ok
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                }`}
              >
                {testResult.message}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowAccountModal(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAccount}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
              >
                {savingAccount ? 'Saving...' : editingAccount ? 'Save Connection' : 'Connect Account'}
              </button>
            </div>
          </form>
        </div>
      )}


      {/* Account Diagnostic Log Modal */}
      {diagnosticAccount && (() => {
        const liveAcc = diagnosticReport?.account ?? diagnosticAccount;
        const meta = getAccountStatusMeta(liveAcc);
        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl flex flex-col max-h-[90vh]">
              {/* Modal Header */}
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <AccountStatusIndicator account={liveAcc} />
                    <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      <Clock className="w-3 h-3" />
                      Last Synced: {formatBritishDateTime(liveAcc.lastSyncedAt)} ({formatRelativeTime(liveAcc.lastSyncedAt)})
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white mt-1 truncate">
                    Diagnostic Log — {liveAcc.accountName}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {liveAcc.neighbourhood} · {liveAcc.city} ({liveAcc.postcode}) ·{' '}
                    {liveAcc.connectionType === 'official_partner_api' ? 'Official Partner API' : 'Assisted Publishing Queue'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDiagnosticAccount(null)}
                  aria-label="Close diagnostic log"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-5">
                {diagnosticError && (
                  <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{diagnosticError}</span>
                  </div>
                )}

                {liveAcc.healthMessage && !meta.isHealthy && (
                  <div
                    className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-xs ${
                      meta.tone === 'red'
                        ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                        : 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-semibold">Active Connection Issue</div>
                        <div className="mt-0.5">{liveAcc.healthMessage}</div>
                      </div>
                    </div>
                    {liveAcc.status === 'needs_reauth' && currentUser.permissions.canEditProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          setDiagnosticAccount(null);
                          openConnectModal(liveAcc);
                        }}
                        className="px-2.5 py-1 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shrink-0"
                      >
                        Re-authenticate
                      </button>
                    )}
                  </div>
                )}

                {diagnosticLoading && !diagnosticReport ? (
                  <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                    Running connection diagnostics and loading event history...
                  </div>
                ) : diagnosticReport ? (
                  <>
                    {/* Preflight Checks */}
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Connection Preflight Checks
                      </h4>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/40">
                        {diagnosticReport.checks.map((chk) => {
                          const dotColor =
                            chk.status === 'pass'
                              ? 'bg-emerald-600 dark:bg-emerald-500'
                              : chk.status === 'warning'
                                ? 'bg-amber-500 dark:bg-amber-400'
                                : 'bg-red-600 dark:bg-red-500';
                          const labelColor =
                            chk.status === 'pass'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : chk.status === 'warning'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-red-700 dark:text-red-400';
                          return (
                            <div key={chk.id} className="px-4 py-3 flex items-start justify-between gap-3 text-xs">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white">{chk.label}</div>
                                <div className="text-slate-600 dark:text-slate-400 mt-0.5 break-all">{chk.detail}</div>
                              </div>
                              <span className={`inline-flex items-center gap-1.5 font-medium shrink-0 ${labelColor}`}>
                                <span aria-hidden="true" className={`w-2 h-2 rounded-full ${dotColor}`} />
                                <span>{chk.status === 'pass' ? 'OK' : chk.status === 'warning' ? 'Warning' : 'Failed'}</span>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Troubleshooting Guidance */}
                    {diagnosticReport.troubleshootingTips.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Troubleshooting Guidance
                        </h4>
                        <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 list-disc list-inside">
                          {diagnosticReport.troubleshootingTips.map((tip, idx) => (
                            <li key={idx}>{tip}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Failed Post Deliveries */}
                    {diagnosticReport.recentErrors.length > 0 && (
                      <div className="space-y-2">
                        <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Post Delivery Errors ({diagnosticReport.recentErrors.length})
                        </h4>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-red-200 dark:border-red-900/70 rounded-xl bg-red-50/40 dark:bg-red-950/20">
                          {diagnosticReport.recentErrors.map((errItem) => (
                            <div key={errItem.postId} className="px-4 py-2.5 text-xs space-y-0.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-slate-900 dark:text-white truncate">
                                  {errItem.title}
                                </span>
                                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                                  {formatBritishDateTime(errItem.updatedAt)} · Retries: {errItem.retryCount}
                                </span>
                              </div>
                              <div className="text-red-700 dark:text-red-400">{errItem.errorMessage}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Account Event Timeline */}
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Connection &amp; Sync History ({diagnosticReport.logs.length})
                      </h4>
                      {diagnosticReport.logs.length === 0 ? (
                        <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                          No connection or publishing events recorded for this account yet. Run a live diagnostic check below to record the first trace.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl max-h-64 overflow-y-auto">
                          {diagnosticReport.logs.map((log) => {
                            const dotClass =
                              log.status === 'success'
                                ? 'bg-emerald-600 dark:bg-emerald-500'
                                : log.status === 'warning'
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : log.status === 'error'
                                    ? 'bg-red-600 dark:bg-red-500'
                                    : 'bg-slate-400 dark:bg-slate-500';
                            return (
                              <div key={log.id} className="px-4 py-2.5 text-xs space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-white">
                                    <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${dotClass}`} />
                                    <span>{log.action}</span>
                                  </span>
                                  <span className="font-mono tabular-nums text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                                    {formatBritishDateTime(log.createdAt)} · {log.actor}
                                  </span>
                                </div>
                                <p className="text-slate-600 dark:text-slate-400 pl-3.5">{log.details}</p>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </>
                ) : null}
              </div>

              {/* Modal Footer */}
              <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-950/40 rounded-b-xl">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyDiagnostics}
                    disabled={diagnosticLoading}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    {diagnosticCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{diagnosticCopied ? 'Copied Report' : 'Copy Diagnostics'}</span>
                  </button>
                  {currentUser.permissions.canEditProfile && (
                    <button
                      type="button"
                      onClick={handleRunDiagnosticTest}
                      disabled={diagnosticTesting}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${diagnosticTesting ? 'animate-spin' : ''}`} />
                      <span>{diagnosticTesting ? 'Running Check...' : 'Run Live Diagnostic Check'}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setDiagnosticAccount(null)}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
