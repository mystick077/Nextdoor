import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Globe,
  Link2,
  MapPin,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlink,
  Wifi,
  Wrench,
  XCircle,
} from 'lucide-react';
import {
  apiFetch,
  DEFAULT_SURREY_LOCATIONS,
  formatBritishDateTime,
  formatRelativeTime,
} from '../lib/api';
import type {
  AccountDiagnosticReport,
  AutomationGlobalSettings,
  BusinessKnowledgeBase,
  BusinessProfile,
  DashboardSummary,
  KnowledgeBaseArticle,
  KnowledgeBaseProject,
  KnowledgeBaseServiceGroup,
  KnowledgeBaseTestimonial,
  LeadItem,
  NextdoorAccount,
  PortfolioImageItem,
  PostItem,
  SurreyOakServiceCategory,
  TeamMember,
} from '../types';
import { PerformanceOverview } from './PerformanceOverview';

export type SurreyOakSectionKey =
  | 'overview'
  | 'nextdoor-account'
  | 'knowledge-base'
  | 'service-categories'
  | 'local-targeting';

interface SurreyOakMarketingViewProps {
  section: SurreyOakSectionKey;
  profile: BusinessProfile | null;
  knowledgeBase: BusinessKnowledgeBase | null;
  summary?: DashboardSummary | null;
  accounts: NextdoorAccount[];
  posts: PostItem[];
  leads: LeadItem[];
  images: PortfolioImageItem[];
  globalSettings: AutomationGlobalSettings | null;
  currentUser: TeamMember;
  onNavigate: (nav: string) => void;
  onOpenConnectWizard: () => void;
  onRefresh: () => Promise<void>;
}

function getNextdoorStatusSummary(account: NextdoorAccount | null): {
  label:
    | 'Connected'
    | 'Disconnected'
    | 'Authentication Required'
    | 'Publishing Restricted'
    | 'Integration Error';
  toneClass: string;
  dotClass: string;
  detail: string;
} {
  if (!account) {
    return {
      label: 'Disconnected',
      toneClass: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700',
      dotClass: 'bg-slate-400',
      detail: 'No Nextdoor Business account is currently connected to Surrey OAK Landscapes.',
    };
  }
  if (account.status === 'needs_reauth') {
    return {
      label: 'Authentication Required',
      toneClass: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      detail: account.healthMessage || 'Partner API token expired or missing. Re-authentication required.',
    };
  }
  if (account.status === 'connection_failed') {
    return {
      label: 'Integration Error',
      toneClass: 'text-red-800 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800',
      dotClass: 'bg-red-600',
      detail: account.healthMessage || 'Nextdoor endpoint or business page verification failed.',
    };
  }
  if (account.status === 'paused' || account.postsToday >= account.dailyPostLimit) {
    return {
      label: 'Publishing Restricted',
      toneClass: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800',
      dotClass: 'bg-amber-500',
      detail:
        account.status === 'paused'
          ? 'Publishing is paused on this Nextdoor account.'
          : `Daily post limit reached (${account.postsToday}/${account.dailyPostLimit}).`,
    };
  }
  return {
    label: 'Connected',
    toneClass: 'text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800',
    dotClass: 'bg-emerald-600',
    detail:
      account.connectionType === 'official_partner_api'
        ? 'Connected via Official Nextdoor Partner API with automated dispatch permissions.'
        : 'Connected via Nextdoor Business Page (Compliant Assisted Publishing & One-Click Queue active).',
  };
}

export function SurreyOakMarketingView({
  section,
  profile,
  knowledgeBase,
  summary = null,
  accounts,
  posts,
  leads,
  images,
  globalSettings,
  currentUser,
  onNavigate,
  onOpenConnectWizard,
  onRefresh,
}: SurreyOakMarketingViewProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [syncingWebsite, setSyncingWebsite] = useState(false);
  const [savingKb, setSavingKb] = useState(false);

  // Editable Knowledge Base local state
  const [kbOverview, setKbOverview] = useState('');
  const [kbAddress, setKbAddress] = useState('');
  const [kbConsultation, setKbConsultation] = useState('');
  const [serviceGroups, setServiceGroups] = useState<KnowledgeBaseServiceGroup[]>([]);
  const [projects, setProjects] = useState<KnowledgeBaseProject[]>([]);
  const [testimonials, setTestimonials] = useState<KnowledgeBaseTestimonial[]>([]);
  const [blogArticles, setBlogArticles] = useState<KnowledgeBaseArticle[]>([]);

  // New sub-item forms
  const [newSubService, setNewSubService] = useState<{
    category: SurreyOakServiceCategory;
    name: string;
    description: string;
  }>({ category: 'Garden Design', name: '', description: '' });
  const [newProject, setNewProject] = useState<Omit<KnowledgeBaseProject, 'id' | 'verified'>>({
    title: '',
    location: 'Camberley',
    serviceCategory: 'Landscaping',
    summary: '',
    imageUrl: '',
  });
  const [newTestimonial, setNewTestimonial] = useState<Omit<KnowledgeBaseTestimonial, 'id'>>({
    clientName: '',
    location: 'Surrey',
    quote: '',
    serviceCategory: 'Garden Design',
    verifiedSource: '',
  });
  const [newLocationInput, setNewLocationInput] = useState('');
  const [locationsList, setLocationsList] = useState<string[]>([]);

  // Nextdoor Account modal / diagnostics
  const [connectModalOpen, setConnectModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<NextdoorAccount | null>(null);
  const [accountForm, setAccountForm] = useState({
    accountName: 'Surrey OAK Landscapes',
    pageUrl: 'https://nextdoor.co.uk/',
    neighbourhood: 'Camberley & Frimley',
    city: 'Camberley',
    postcode: 'GU16 7ER',
    connectionType: 'assisted_publishing_queue' as 'official_partner_api' | 'assisted_publishing_queue',
    dailyPostLimit: 2,
    apiEndpoint: '',
    partnerToken: '',
  });
  const [savingAccount, setSavingAccount] = useState(false);
  const [testingAccountConn, setTestingAccountConn] = useState(false);
  const [accountTestResult, setAccountTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [diagnosticReport, setDiagnosticReport] = useState<AccountDiagnosticReport | null>(null);
  const [runningAccountId, setRunningAccountId] = useState<string | null>(null);

  useEffect(() => {
    if (knowledgeBase) {
      setKbOverview(knowledgeBase.overview);
      setKbAddress(knowledgeBase.address);
      setKbConsultation(knowledgeBase.consultationInfo);
      setServiceGroups(knowledgeBase.serviceGroups);
      setProjects(knowledgeBase.projects);
      setTestimonials(knowledgeBase.testimonials);
      setBlogArticles(knowledgeBase.blogArticles);
    }
  }, [knowledgeBase]);

  useEffect(() => {
    if (profile) {
      setLocationsList(profile.serviceAreas);
    }
  }, [profile]);

  const primaryAccount = accounts[0] ?? null;
  const accountSummary = getNextdoorStatusSummary(primaryAccount);
  const canEdit = currentUser.permissions.canEditProfile;

  const surreyPosts = posts;
  const publishedCount = surreyPosts.filter(
    (p) => p.status === 'published' || p.status === 'manually_published'
  ).length;
  const scheduledCount = surreyPosts.filter((p) => p.status === 'scheduled').length;
  const awaitingApprovalCount = surreyPosts.filter((p) => p.status === 'awaiting_approval').length;
  const failedCount = surreyPosts.filter((p) => p.status === 'failed').length;
  const confirmedServiceCount = serviceGroups
    .filter((g) => g.confirmed)
    .reduce((acc, g) => acc + g.items.filter((i) => i.confirmed).length, 0);

  async function handleSyncWebsite() {
    setSyncingWebsite(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        knowledgeBase: BusinessKnowledgeBase;
        discoveredServiceHints: string[];
      }>('/api/surrey-oak/knowledge-base/sync', { method: 'POST' });
      await onRefresh();
      setFeedback(
        `${res.knowledgeBase.syncMessage}${
          res.discoveredServiceHints.length > 0
            ? ` Services referenced: ${res.discoveredServiceHints.slice(0, 6).join(', ')}.`
            : ''
        }`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Website sync failed.');
    } finally {
      setSyncingWebsite(false);
    }
  }

  async function handleSaveKnowledgeBase(nextGroups?: KnowledgeBaseServiceGroup[], nextProjects?: KnowledgeBaseProject[], nextTestimonials?: KnowledgeBaseTestimonial[]) {
    setSavingKb(true);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch('/api/surrey-oak/knowledge-base', {
        method: 'PUT',
        body: JSON.stringify({
          address: kbAddress,
          overview: kbOverview,
          consultationInfo: kbConsultation,
          serviceGroups: nextGroups ?? serviceGroups,
          projects: nextProjects ?? projects,
          testimonials: nextTestimonials ?? testimonials,
          blogArticles,
        }),
      });
      await onRefresh();
      setFeedback('Surrey OAK Landscapes Knowledge Base saved.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Knowledge Base.');
    } finally {
      setSavingKb(false);
    }
  }

  function handleToggleCategoryConfirmed(code: KnowledgeBaseServiceGroup['code']) {
    const updated = serviceGroups.map((g) =>
      g.code === code ? { ...g, confirmed: !g.confirmed } : g
    );
    setServiceGroups(updated);
    void handleSaveKnowledgeBase(updated);
  }

  function handleToggleSubServiceConfirmed(code: KnowledgeBaseServiceGroup['code'], itemId: string) {
    const updated = serviceGroups.map((g) =>
      g.code === code
        ? {
            ...g,
            items: g.items.map((item) =>
              item.id === itemId ? { ...item, confirmed: !item.confirmed } : item
            ),
          }
        : g
    );
    setServiceGroups(updated);
    void handleSaveKnowledgeBase(updated);
  }

  function handleAddSubService(e: React.FormEvent) {
    e.preventDefault();
    if (!newSubService.name.trim()) return;
    const updated = serviceGroups.map((g) =>
      g.category === newSubService.category
        ? {
            ...g,
            confirmed: true,
            items: [
              ...g.items,
              {
                id: `svc-${Date.now().toString(36)}`,
                name: newSubService.name.trim(),
                description:
                  newSubService.description.trim() ||
                  'Confirmed Surrey OAK Landscapes service offering.',
                confirmed: true,
              },
            ],
          }
        : g
    );
    setServiceGroups(updated);
    setNewSubService({ ...newSubService, name: '', description: '' });
    void handleSaveKnowledgeBase(updated);
  }

  function handleAddProject(e: React.FormEvent) {
    e.preventDefault();
    if (!newProject.title.trim() || !newProject.summary.trim()) return;
    const updated = [
      ...projects,
      {
        id: `proj-${Date.now().toString(36)}`,
        title: newProject.title.trim(),
        location: newProject.location.trim() || 'Surrey',
        serviceCategory: newProject.serviceCategory,
        summary: newProject.summary.trim(),
        imageUrl: newProject.imageUrl.trim() || images[0]?.imageUrl || '',
        verified: true,
      },
    ];
    setProjects(updated);
    setNewProject({
      title: '',
      location: 'Camberley',
      serviceCategory: 'Landscaping',
      summary: '',
      imageUrl: '',
    });
    void handleSaveKnowledgeBase(undefined, updated);
  }

  function handleAddTestimonial(e: React.FormEvent) {
    e.preventDefault();
    if (!newTestimonial.clientName.trim() || !newTestimonial.quote.trim() || !newTestimonial.verifiedSource.trim()) {
      setErrorMsg('Verified client name, quote, and verified source URL or record reference are required.');
      return;
    }
    const updated = [
      ...testimonials,
      {
        id: `test-${Date.now().toString(36)}`,
        clientName: newTestimonial.clientName.trim(),
        location: newTestimonial.location.trim() || 'Surrey',
        quote: newTestimonial.quote.trim(),
        serviceCategory: newTestimonial.serviceCategory,
        verifiedSource: newTestimonial.verifiedSource.trim(),
      },
    ];
    setTestimonials(updated);
    setNewTestimonial({
      clientName: '',
      location: 'Surrey',
      quote: '',
      serviceCategory: 'Garden Design',
      verifiedSource: '',
    });
    void handleSaveKnowledgeBase(undefined, undefined, updated);
  }

  async function handleSaveLocations(nextList: string[]) {
    setErrorMsg(null);
    setFeedback(null);
    try {
      await apiFetch('/api/surrey-oak/local-targeting', {
        method: 'PUT',
        body: JSON.stringify({ locations: nextList }),
      });
      setLocationsList(nextList);
      await onRefresh();
      setFeedback(`Saved ${nextList.length} targeted Surrey locations.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save Surrey locations.');
    }
  }

  async function handleSaveAccount(e: React.FormEvent) {
    e.preventDefault();
    setSavingAccount(true);
    setErrorMsg(null);
    setFeedback(null);
    try {
      if (editingAccount) {
        await apiFetch(`/api/nextdoor-accounts/${editingAccount.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            businessProfileId: profile?.id ?? 'bp-surrey-oak',
            ...accountForm,
          }),
        });
        setFeedback(`Updated Nextdoor account "${accountForm.accountName}".`);
      } else {
        await apiFetch('/api/nextdoor-accounts', {
          method: 'POST',
          body: JSON.stringify({
            businessProfileId: profile?.id ?? 'bp-surrey-oak',
            ...accountForm,
          }),
        });
        setFeedback(`Connected Nextdoor account "${accountForm.accountName}".`);
      }
      setConnectModalOpen(false);
      setEditingAccount(null);
      setAccountTestResult(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setSavingAccount(false);
    }
  }

  async function handleTestAccountFormConnection() {
    setTestingAccountConn(true);
    setAccountTestResult(null);
    try {
      const res = await apiFetch<{ ok: boolean; message?: string }>('/api/nextdoor-accounts/test-connection', {
        method: 'POST',
        body: JSON.stringify({
          accountId: editingAccount?.id,
          persist: false,
          connectionType: accountForm.connectionType,
          pageUrl: accountForm.pageUrl,
          apiEndpoint: accountForm.apiEndpoint,
          partnerToken: accountForm.partnerToken,
        }),
      });
      setAccountTestResult({ ok: res.ok, message: res.message || 'Connection verified.' });
    } catch (err) {
      setAccountTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection verification failed.',
      });
    } finally {
      setTestingAccountConn(false);
    }
  }

  async function handleSyncAccount(accId: string) {
    setRunningAccountId(accId);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await apiFetch<NextdoorAccount>(`/api/nextdoor-accounts/${accId}/sync`, {
        method: 'POST',
      });
      await onRefresh();
      setFeedback(
        updated.status === 'connected' || updated.status === 'assisted_mode'
          ? `Health check passed for "${updated.accountName}".`
          : `Health check flagged "${updated.accountName}": ${updated.healthMessage || updated.status}`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setRunningAccountId(null);
    }
  }

  async function handleOpenDiagnostics(accId: string) {
    setRunningAccountId(accId);
    setErrorMsg(null);
    try {
      const report = await apiFetch<AccountDiagnosticReport>(`/api/nextdoor-accounts/${accId}/diagnostics`);
      setDiagnosticReport(report);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load diagnostic logs.');
    } finally {
      setRunningAccountId(null);
    }
  }

  async function handleToggleAccountPause(acc: NextdoorAccount) {
    setRunningAccountId(acc.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      const updated = await apiFetch<NextdoorAccount>(`/api/nextdoor-accounts/${acc.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          status: acc.status === 'paused' ? 'connected' : 'paused',
        }),
      });
      await onRefresh();
      setFeedback(
        updated.status === 'paused'
          ? `Paused "${acc.accountName}".`
          : `Resumed "${acc.accountName}".`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update Nextdoor account status.');
    } finally {
      setRunningAccountId(null);
    }
  }

  async function handleDisconnectAccount(acc: NextdoorAccount) {
    setRunningAccountId(acc.id);
    setFeedback(null);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/nextdoor-accounts/${acc.id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback(`Disconnected "${acc.accountName}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to disconnect Nextdoor account.');
    } finally {
      setRunningAccountId(null);
    }
  }

  const feedbackBanner = (
    <>
      {feedback && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          <span>{feedback}</span>
        </div>
      )}
      {errorMsg && (
        <div className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
    </>
  );

  // --- SECTION 1: BUSINESS OVERVIEW ---
  if (section === 'overview') {
    const featuredVisual =
      images.find((i) => i.approved) ??
      images[0] ?? {
        title: 'Bespoke Surrey Garden Design & Sandstone Terrace',
        location: 'Surrey, UK',
        imageUrl: '/src/assets/images/surrey_oak_garden_design_1796382769506.jpg',
        altText: 'Surrey OAK Landscapes garden terrace and planting design',
      };

    return (
      <div className="space-y-7">
        {/* Hero / Architectural Identity Showcase */}
        <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-2xl overflow-hidden grid grid-cols-1 xl:grid-cols-12 items-stretch">
          <div className="xl:col-span-8 p-6 sm:p-7 flex flex-col justify-between gap-6">
            <div className="flex items-start gap-4 min-w-0">
              <img
                src={profile?.logoUrl || '/src/assets/images/surrey_oak_logo_1796382768769.jpg'}
                alt="Surrey OAK Landscapes"
                referrerPolicy="no-referrer"
                className="w-16 h-16 rounded-xl object-cover border border-stone-200 dark:border-slate-700 shrink-0"
              />
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-3">
                  <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    Surrey OAK Landscapes
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-medium rounded-md border ${accountSummary.toneClass}`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${accountSummary.dotClass}`} />
                    <span>Nextdoor: {accountSummary.label}</span>
                  </span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                  {knowledgeBase?.overview || profile?.description}
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-stone-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <span>{knowledgeBase?.address || 'QUATRO HOUSE, Frimley Rd, Camberley GU16 7ER'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">{profile?.phone || '07356 220249'}</span>
                <span aria-hidden="true">·</span>
                <span>{profile?.email || 'info@surreyoaklandscapes.co.uk'}</span>
                <span aria-hidden="true">·</span>
                <a
                  href={profile?.website || 'https://surreyoaklandscapes.co.uk/'}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[#144530] dark:text-emerald-400 font-medium hover:underline"
                >
                  <span>surreyoaklandscapes.co.uk</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {canEdit && (
                  <button
                    type="button"
                    onClick={handleSyncWebsite}
                    disabled={syncingWebsite}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingWebsite ? 'animate-spin' : ''}`} />
                    <span>{syncingWebsite ? 'Syncing Website...' : 'Sync Website Content'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onNavigate('surrey-ai-generator')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#144530] hover:bg-[#1a583d] text-white surface-transition whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                  <span>Generate Surrey OAK Post</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Featured Portfolio Panel */}
          <div className="xl:col-span-4 relative min-h-[210px] xl:min-h-full bg-[#143628] overflow-hidden">
            <img
              src={featuredVisual.imageUrl}
              alt={featuredVisual.altText || featuredVisual.title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/15"
            />
            <div className="relative z-10 h-full p-5 flex flex-col justify-end text-white">
              <div className="text-[11px] font-medium text-emerald-200">
                Featured Portfolio · {featuredVisual.location}
              </div>
              <div className="text-sm font-semibold text-white mt-0.5 line-clamp-2">
                {featuredVisual.title}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('surrey-image-library')}
                className="mt-2.5 self-start text-xs font-medium text-white/95 hover:text-white underline underline-offset-4"
              >
                Open Image Library
              </button>
            </div>
          </div>
        </div>

        {feedbackBanner}

        {/* Verified Operational KPIs (Strictly real counts — 0 fabricated metrics) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Posts Published</div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums mt-1.5">
              {publishedCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Verified Nextdoor posts</div>
          </div>
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Scheduled Queue</div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums mt-1.5">
              {scheduledCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Europe/London cadence</div>
          </div>
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Awaiting Approval</div>
            <div className="text-2xl font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums mt-1.5">
              {awaitingApprovalCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Ready for review</div>
          </div>
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Confirmed Services</div>
            <div className="text-2xl font-semibold text-[#144530] dark:text-emerald-400 font-mono tabular-nums mt-1.5">
              {confirmedServiceCount}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Across categories A–F</div>
          </div>
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Approved Visuals</div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums mt-1.5">
              {images.filter((i) => i.approved).length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Surrey portfolio assets</div>
          </div>
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Tracked Leads</div>
            <div className="text-2xl font-semibold text-slate-900 dark:text-white font-mono tabular-nums mt-1.5">
              {leads.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {failedCount > 0 ? `${failedCount} failed delivery` : 'Recorded enquiries'}
            </div>
          </div>
        </div>

        {/* Performance Overview Summary + Recharts Bar Chart */}
        <PerformanceOverview
          summary={summary}
          posts={surreyPosts}
          leads={leads}
          onNavigate={onNavigate}
          analyticsTarget="surrey-analytics"
        />

        {/* Operational Status Cards */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Nextdoor Publishing Channel</h3>
                <Link2 className="w-4 h-4 text-[#144530] dark:text-emerald-400" />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{accountSummary.detail}</p>
            </div>
            <div className="pt-3 border-t border-stone-100 dark:border-slate-800 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('surrey-nextdoor-account')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition"
              >
                Manage Account
              </button>
              <button
                type="button"
                onClick={() => onNavigate('surrey-auto-publishing')}
                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#144530] text-white hover:bg-[#1a583d] surface-transition"
              >
                Publishing Queue
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Publishing Mode &amp; Cadence</h3>
                <ShieldCheck className="w-4 h-4 text-[#144530] dark:text-emerald-400" />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
                <div>
                  Active Mode:{' '}
                  <strong className="text-slate-900 dark:text-white capitalize">
                    {globalSettings?.publishingMode ?? 'approval'} Mode
                  </strong>
                </div>
                <div className="font-mono tabular-nums">
                  Quiet Hours: {globalSettings?.quietHoursStart ?? '21:00'}–{globalSettings?.quietHoursEnd ?? '07:30'}{' '}
                  ({globalSettings?.timezone ?? 'Europe/London'})
                </div>
                <div className="font-mono tabular-nums">
                  Caps: {globalSettings?.maxPostsPerDay ?? 2}/day · {globalSettings?.maxPostsPerWeek ?? 5}/week ·{' '}
                  {globalSettings?.maxPromoPostsPerDay ?? 1} promo/day
                </div>
              </div>
            </div>
            <div className="pt-3 border-t border-stone-100 dark:border-slate-800 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('surrey-approval-centre')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition"
              >
                Approval Centre ({awaitingApprovalCount})
              </button>
              <button
                type="button"
                onClick={() => onNavigate('surrey-automation-settings')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition"
              >
                Configure Rules
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Knowledge Base &amp; Surrey Reach</h3>
                <Globe className="w-4 h-4 text-[#144530] dark:text-emerald-400" />
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5">
                <div>
                  Target Surrey Towns:{' '}
                  <strong className="text-slate-900 dark:text-white font-mono tabular-nums">
                    {locationsList.length} locations
                  </strong>
                </div>
                <div>
                  Website Sync Status:{' '}
                  <strong className="text-slate-900 dark:text-white capitalize">
                    {knowledgeBase?.syncStatus ?? 'never'}
                  </strong>{' '}
                  ({formatRelativeTime(knowledgeBase?.lastSyncedAt)})
                </div>
                <div className="truncate text-[11px] text-slate-500">
                  {locationsList.slice(0, 6).join(', ')}
                  {locationsList.length > 6 ? ` +${locationsList.length - 6} more` : ''}
                </div>
              </div>
            </div>
            <div className="pt-3 border-t border-stone-100 dark:border-slate-800 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate('surrey-knowledge-base')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition"
              >
                Knowledge Base
              </button>
              <button
                type="button"
                onClick={() => onNavigate('surrey-local-targeting')}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-stone-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-stone-50 dark:hover:bg-slate-800 surface-transition"
              >
                Surrey Targeting
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- SECTION 2: DEDICATED NEXTDOOR ACCOUNT ---
  if (section === 'nextdoor-account') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — Nextdoor Account Integration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Connect the company&apos;s Nextdoor business account via Official Partner API or verified Business Page Assisted Publishing.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditingAccount(null);
                setAccountForm({
                  accountName: 'Surrey OAK Landscapes',
                  pageUrl: 'https://nextdoor.co.uk/',
                  neighbourhood: 'Camberley & Frimley',
                  city: 'Camberley',
                  postcode: 'GU16 7ER',
                  connectionType: 'assisted_publishing_queue',
                  dailyPostLimit: 2,
                  apiEndpoint: '',
                  partnerToken: '',
                });
                setAccountTestResult(null);
                setConnectModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white whitespace-nowrap"
            >
              <Link2 className="w-3.5 h-3.5 text-lime-400" />
              <span>Connect Nextdoor Account</span>
            </button>
          )}
        </div>

        {feedbackBanner}

        {/* Prominent Connection Status Card */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Primary Integration Status
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`inline-flex items-center gap-2 px-3 py-1 text-xs font-semibold rounded-lg border ${accountSummary.toneClass}`}
                >
                  <span className={`w-2 h-2 rounded-full ${accountSummary.dotClass}`} />
                  <span>{accountSummary.label}</span>
                </span>
                {primaryAccount && (
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Last Synced: {formatRelativeTime(primaryAccount.lastSyncedAt)} (
                    {formatBritishDateTime(primaryAccount.lastSyncedAt)})
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 pt-1">{accountSummary.detail}</p>
            </div>

            {!primaryAccount && canEdit && (
              <button
                type="button"
                onClick={onOpenConnectWizard}
                className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Open Full Accounts Wizard
              </button>
            )}
          </div>

          {accounts.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center space-y-3">
              <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                No Nextdoor account connected to Surrey OAK Landscapes yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
                Posts are never falsely marked published. Connect your Official Nextdoor Partner API credentials for direct automated dispatch, or connect your Nextdoor Business Page URL to enable the Ready-to-Publish Assisted Queue.
              </p>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setAccountTestResult(null);
                    setConnectModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>Connect Surrey OAK Nextdoor Account</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {accounts.map((acc) => {
                const statusMeta = getNextdoorStatusSummary(acc);
                const busy = runningAccountId === acc.id;
                return (
                  <div key={acc.id} className="py-5 first:pt-2 last:pb-0 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                            {acc.accountName}
                          </h3>
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-medium rounded-md border ${statusMeta.toneClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                            <span>{statusMeta.label}</span>
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {acc.neighbourhood} · {acc.city} ({acc.postcode})
                        </div>
                        {acc.pageUrl && (
                          <a
                            href={acc.pageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs text-emerald-800 dark:text-lime-400 hover:underline"
                          >
                            <span>{acc.pageUrl}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>

                      <div className="text-right text-xs space-y-1">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {acc.connectionType === 'official_partner_api'
                            ? 'Official Partner API (Direct Auto-Publish)'
                            : 'Verified Business Page (Assisted Publish Queue)'}
                        </div>
                        <div className="font-mono tabular-nums text-slate-500">
                          Quota: {acc.postsToday}/{acc.dailyPostLimit} posts today
                        </div>
                        {acc.hasPartnerToken && (
                          <div className="font-mono text-[11px] text-slate-400">
                            Token: {acc.maskedToken}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5">
                      <div>
                        <span className="text-slate-400 block text-[11px]">Publishing Permissions</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {acc.connectionType === 'official_partner_api'
                            ? 'Automated Partner Dispatch + Manual Publish'
                            : 'One-Click Copy & Download + Manual Confirmation'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[11px]">Integration Health</span>
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {acc.healthMessage || 'Healthy · No active API errors'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[11px]">Compliance Policy</span>
                        <span className="text-slate-600 dark:text-slate-400">{acc.complianceNotes}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => handleSyncAccount(acc.id)}
                          disabled={busy}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                          <span>Check Integration Health</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleOpenDiagnostics(acc.id)}
                        disabled={busy}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>Diagnostic Log</span>
                      </button>
                      {canEdit && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingAccount(acc);
                              setAccountForm({
                                accountName: acc.accountName,
                                pageUrl: acc.pageUrl,
                                neighbourhood: acc.neighbourhood,
                                city: acc.city,
                                postcode: acc.postcode,
                                connectionType: acc.connectionType,
                                dailyPostLimit: acc.dailyPostLimit,
                                apiEndpoint: acc.apiEndpoint,
                                partnerToken: '',
                              });
                              setAccountTestResult(null);
                              setConnectModalOpen(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>Reconnect / Credentials</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleAccountPause(acc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                          >
                            {acc.status === 'paused' ? (
                              <>
                                <PlayCircle className="w-3.5 h-3.5 text-emerald-700" />
                                <span>Resume</span>
                              </>
                            ) : (
                              <>
                                <PauseCircle className="w-3.5 h-3.5 text-amber-600" />
                                <span>Pause</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDisconnectAccount(acc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                            <span>Disconnect</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Connect / Reconnect Account Modal */}
        {connectModalOpen && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <form
              onSubmit={handleSaveAccount}
              className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {editingAccount ? 'Reconnect / Update Nextdoor Account' : 'Connect Surrey OAK Landscapes to Nextdoor'}
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Connection Authorisation Method
                  </label>
                  <select
                    value={accountForm.connectionType}
                    onChange={(e) =>
                      setAccountForm({
                        ...accountForm,
                        connectionType: e.target.value as 'official_partner_api' | 'assisted_publishing_queue',
                      })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="assisted_publishing_queue">
                      Verified Nextdoor Business Page (Compliant Assisted Publishing Queue)
                    </option>
                    <option value="official_partner_api">
                      Official Nextdoor Partner API (Direct Automated Publishing)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Page Display Name
                  </label>
                  <input
                    required
                    value={accountForm.accountName}
                    onChange={(e) => setAccountForm({ ...accountForm, accountName: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Primary Neighbourhood
                  </label>
                  <input
                    required
                    value={accountForm.neighbourhood}
                    onChange={(e) => setAccountForm({ ...accountForm, neighbourhood: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Town</label>
                  <input
                    value={accountForm.city}
                    onChange={(e) => setAccountForm({ ...accountForm, city: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Postcode</label>
                  <input
                    value={accountForm.postcode}
                    onChange={(e) => setAccountForm({ ...accountForm, postcode: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nextdoor Business Page URL (https://nextdoor.co.uk/...)
                  </label>
                  <input
                    type="url"
                    required={accountForm.connectionType === 'assisted_publishing_queue'}
                    value={accountForm.pageUrl}
                    onChange={(e) => setAccountForm({ ...accountForm, pageUrl: e.target.value })}
                    placeholder="https://nextdoor.co.uk/pages/surrey-oak-landscapes-camberley"
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                {accountForm.connectionType === 'official_partner_api' && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Official Partner API Endpoint (HTTPS)
                      </label>
                      <input
                        type="url"
                        required
                        value={accountForm.apiEndpoint}
                        onChange={(e) => setAccountForm({ ...accountForm, apiEndpoint: e.target.value })}
                        placeholder="https://api.nextdoor.com/partner/v1/posts"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Partner API Bearer Token {editingAccount?.hasPartnerToken ? '(leave blank to keep stored token)' : ''}
                      </label>
                      <input
                        type="password"
                        value={accountForm.partnerToken}
                        onChange={(e) => setAccountForm({ ...accountForm, partnerToken: e.target.value })}
                        placeholder="Stored securely server-side"
                        className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                  </>
                )}

                <div className="flex items-end justify-between gap-3 sm:col-span-2">
                  <div className="w-40">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Daily Post Limit
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={accountForm.dailyPostLimit}
                      onChange={(e) =>
                        setAccountForm({ ...accountForm, dailyPostLimit: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleTestAccountFormConnection}
                    disabled={testingAccountConn}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    <Wifi className="w-3.5 h-3.5" />
                    <span>{testingAccountConn ? 'Testing...' : 'Test Connection'}</span>
                  </button>
                </div>
              </div>

              {accountTestResult && (
                <div
                  className={`px-3.5 py-2.5 rounded-lg border text-xs ${
                    accountTestResult.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                      : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-300'
                  }`}
                >
                  {accountTestResult.message}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setAccountTestResult(null);
                    setConnectModalOpen(false);
                  }}
                  className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingAccount}
                  className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
                >
                  {savingAccount ? 'Verifying...' : editingAccount ? 'Save & Verify' : 'Connect & Verify'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Diagnostics Modal */}
        {diagnosticReport && (
          <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
            <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[85vh] flex flex-col">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                    {diagnosticReport.account.accountName} — Diagnostic Log
                  </h3>
                  <p className="text-xs text-slate-500">
                    Endpoint health, authentication, quota limits, and API delivery errors
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDiagnosticReport(null)}
                  className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
                >
                  Close
                </button>
              </div>

              <div className="overflow-y-auto space-y-4 flex-1">
                <div className="space-y-2">
                  {diagnosticReport.checks.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{c.label}</div>
                        <div className="text-slate-600 dark:text-slate-400 mt-0.5">{c.detail}</div>
                      </div>
                      <span
                        className={`font-semibold uppercase text-[10px] shrink-0 ${
                          c.status === 'pass'
                            ? 'text-emerald-700'
                            : c.status === 'warning'
                              ? 'text-amber-600'
                              : 'text-red-600'
                        }`}
                      >
                        {c.status}
                      </span>
                    </div>
                  ))}
                </div>

                {diagnosticReport.recentErrors.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-red-700 dark:text-red-400">
                      Recent API Delivery Errors
                    </div>
                    {diagnosticReport.recentErrors.map((err) => (
                      <div
                        key={err.postId}
                        className="p-3 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/30 text-xs"
                      >
                        <div className="font-semibold text-slate-900 dark:text-white">{err.title}</div>
                        <div className="text-red-700 dark:text-red-300 mt-0.5">{err.errorMessage}</div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Activity Events</div>
                  {diagnosticReport.logs.length === 0 ? (
                    <div className="text-xs text-slate-400">No connection events logged yet.</div>
                  ) : (
                    diagnosticReport.logs.map((l) => (
                      <div key={l.id} className="py-2 border-b border-slate-100 dark:border-slate-800 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-900 dark:text-white">{l.action}</span>
                          <span className="font-mono text-[10px] text-slate-400">
                            {formatBritishDateTime(l.createdAt)}
                          </span>
                        </div>
                        <div className="text-slate-600 dark:text-slate-400">{l.details}</div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // --- SECTION 3: BUSINESS KNOWLEDGE BASE ---
  if (section === 'knowledge-base') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — Business Knowledge Base
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Single source of truth for AI generation. Never invents unconfirmed services, customer reviews, awards, or prices.
            </p>
          </div>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleSyncWebsite}
                disabled={syncingWebsite}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-lime-400 ${syncingWebsite ? 'animate-spin' : ''}`} />
                <span>{syncingWebsite ? 'Syncing Website Content...' : 'Sync Website Content'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveKnowledgeBase()}
                disabled={savingKb}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingKb ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          )}
        </div>

        {feedbackBanner}

        {/* Website Sync Status Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">Official Website Reference:</span>
              <a
                href={profile?.website || 'https://surreyoaklandscapes.co.uk/'}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-800 dark:text-lime-400 hover:underline font-medium"
              >
                {profile?.website || 'https://surreyoaklandscapes.co.uk/'}
              </a>
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {knowledgeBase?.syncMessage || 'Click Sync Website Content to pull live updates.'}
            </div>
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500">
            Last Synced: {knowledgeBase?.lastSyncedAt ? formatBritishDateTime(knowledgeBase.lastSyncedAt) : 'Not synced yet'}
          </div>
        </div>

        {/* Core Business & Consultation Copy */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Official Business Identity &amp; Overview</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
              <div>
                <span className="text-slate-400 block">Telephone</span>
                <span className="font-mono text-slate-900 dark:text-white">{profile?.phone || '07356 220249'}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Email</span>
                <span className="text-slate-900 dark:text-white">{profile?.email || 'info@surreyoaklandscapes.co.uk'}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Primary Market</span>
                <span className="text-slate-900 dark:text-white">{knowledgeBase?.primaryMarket || 'Surrey, United Kingdom'}</span>
              </div>
              <div>
                <span className="text-slate-400 block">Language</span>
                <span className="text-slate-900 dark:text-white">{knowledgeBase?.language || 'British English'}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Registered Address
              </label>
              <input
                disabled={!canEdit}
                value={kbAddress}
                onChange={(e) => setKbAddress(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Verified Company Overview
              </label>
              <textarea
                rows={4}
                disabled={!canEdit}
                value={kbOverview}
                onChange={(e) => setKbOverview(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Consultation &amp; Quotation Policy
              </label>
              <textarea
                rows={3}
                disabled={!canEdit}
                value={kbConsultation}
                onChange={(e) => setKbConsultation(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          {/* Indexed Website Snapshot & Blog Articles */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Synced Website Snapshot &amp; Articles ({blogArticles.length})
            </h3>
            <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-[11px] text-slate-600 dark:text-slate-400 max-h-40 overflow-y-auto leading-relaxed">
              {knowledgeBase?.websiteSnapshotText || 'No website snapshot indexed yet.'}
            </div>
            <div className="space-y-2">
              {blogArticles.map((art) => (
                <div
                  key={art.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="font-semibold text-slate-900 dark:text-white">{art.title}</div>
                  <div className="text-slate-500 dark:text-slate-400">{art.summary}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Portfolio Projects & Verified Testimonials */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Verified Projects */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Verified Portfolio Projects ({projects.length})
            </h3>
            <div className="space-y-3">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-semibold text-slate-900 dark:text-white">{p.title}</div>
                    <div className="text-[11px] text-emerald-800 dark:text-lime-400">
                      {p.serviceCategory} · {p.location}
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{p.summary}</p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => {
                        const updated = projects.filter((item) => item.id !== p.id);
                        setProjects(updated);
                        void handleSaveKnowledgeBase(undefined, updated);
                      }}
                      className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      title="Remove project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canEdit && (
              <form onSubmit={handleAddProject} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Add Verified Portfolio Project</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Project title"
                    value={newProject.title}
                    onChange={(e) => setNewProject({ ...newProject, title: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    value={newProject.serviceCategory}
                    onChange={(e) =>
                      setNewProject({ ...newProject, serviceCategory: e.target.value as SurreyOakServiceCategory })
                    }
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {serviceGroups.map((g) => (
                      <option key={g.code} value={g.category}>
                        {g.category}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    list="kb-project-locations"
                    placeholder="Surrey Town (e.g. Guildford)"
                    value={newProject.location}
                    onChange={(e) => setNewProject({ ...newProject, location: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <datalist id="kb-project-locations">
                    {locationsList.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                  <select
                    value={newProject.imageUrl}
                    onChange={(e) => setNewProject({ ...newProject, imageUrl: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Auto-select approved portfolio photo</option>
                    {images.map((img) => (
                      <option key={img.id} value={img.imageUrl}>
                        {img.title} ({img.category})
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Factual project summary"
                  value={newProject.summary}
                  onChange={(e) => setNewProject({ ...newProject, summary: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-900 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Verified Project</span>
                </button>
              </form>
            )}
          </div>

          {/* Verified Testimonials */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Verified Customer Testimonials ({testimonials.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Only explicitly verified client reviews added here may be referenced by AI. Never fabricate testimonials.
              </p>
            </div>

            {testimonials.length === 0 ? (
              <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                No verified testimonials stored yet. Add only real verified reviews from your website or Google/Nextdoor profile.
              </div>
            ) : (
              <div className="space-y-3">
                {testimonials.map((t) => (
                  <div
                    key={t.id}
                    className="flex items-start justify-between gap-3 p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {t.clientName} · {t.location}
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 italic">&ldquo;{t.quote}&rdquo;</p>
                      <div className="text-[11px] text-slate-400">Source: {t.verifiedSource}</div>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => {
                          const updated = testimonials.filter((item) => item.id !== t.id);
                          setTestimonials(updated);
                          void handleSaveKnowledgeBase(undefined, undefined, updated);
                        }}
                        className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canEdit && (
              <form onSubmit={handleAddTestimonial} className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">Add Verified Testimonial</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    required
                    placeholder="Client name / initials"
                    value={newTestimonial.clientName}
                    onChange={(e) => setNewTestimonial({ ...newTestimonial, clientName: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    placeholder="Verified source (e.g. Google Review)"
                    value={newTestimonial.verifiedSource}
                    onChange={(e) => setNewTestimonial({ ...newTestimonial, verifiedSource: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    list="kb-testimonial-locations"
                    placeholder="Surrey Town (e.g. Cobham)"
                    value={newTestimonial.location}
                    onChange={(e) => setNewTestimonial({ ...newTestimonial, location: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <datalist id="kb-testimonial-locations">
                    {locationsList.map((loc) => (
                      <option key={loc} value={loc} />
                    ))}
                  </datalist>
                  <select
                    value={newTestimonial.serviceCategory}
                    onChange={(e) => setNewTestimonial({ ...newTestimonial, serviceCategory: e.target.value })}
                    className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {serviceGroups.map((g) => (
                      <option key={g.code} value={g.category}>
                        {g.category}
                      </option>
                    ))}
                  </select>
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Exact verified review quote"
                  value={newTestimonial.quote}
                  onChange={(e) => setNewTestimonial({ ...newTestimonial, quote: e.target.value })}
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-900 text-white"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Verified Review</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- SECTION 4: SERVICE CATEGORIES (A–F) ---
  if (section === 'service-categories') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Surrey OAK Landscapes — Service Categories (A–F)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              AI post generation and validation promote only services confirmed as active offerings below.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('surrey-ai-generator')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
          >
            <Sparkles className="w-3.5 h-3.5 text-lime-400" />
            <span>Create Post from Service</span>
          </button>
        </div>

        {feedbackBanner}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {serviceGroups.map((group) => {
            const confirmedSubCount = group.items.filter((i) => i.confirmed).length;
            return (
              <div
                key={group.code}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-emerald-900 text-lime-300">
                        {group.code}
                      </span>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">{group.category}</h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{group.summary}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => handleToggleCategoryConfirmed(group.code)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border shrink-0 ${
                      group.confirmed
                        ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500'
                    }`}
                  >
                    {group.confirmed ? `Confirmed (${confirmedSubCount}/${group.items.length})` : 'Disabled'}
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {group.items.map((item) => (
                    <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">{item.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.description}</div>
                      </div>
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleToggleSubServiceConfirmed(group.code, item.id)}
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border shrink-0 ${
                          item.confirmed
                            ? 'border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30'
                            : 'border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30'
                        }`}
                      >
                        {item.confirmed ? (
                          <>
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Confirmed</span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-3 h-3" />
                            <span>Unconfirmed</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {canEdit && (
          <form
            onSubmit={handleAddSubService}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-end gap-3"
          >
            <div className="min-w-[180px]">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Category
              </label>
              <select
                value={newSubService.category}
                onChange={(e) =>
                  setNewSubService({
                    ...newSubService,
                    category: e.target.value as SurreyOakServiceCategory,
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {serviceGroups.map((g) => (
                  <option key={g.code} value={g.category}>
                    {g.code}. {g.category}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex-1 min-w-[200px]">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Confirmed Sub-Service Name
              </label>
              <input
                required
                placeholder="e.g. Resin-bound garden paths"
                value={newSubService.name}
                onChange={(e) => setNewSubService({ ...newSubService, name: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex-1 min-w-[220px]">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Service Description
              </label>
              <input
                placeholder="Brief verified description"
                value={newSubService.description}
                onChange={(e) => setNewSubService({ ...newSubService, description: e.target.value })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Confirmed Service</span>
            </button>
          </form>
        )}
      </div>
    );
  }

  // --- SECTION 5: LOCAL SURREY TARGETING ---
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Surrey OAK Landscapes — Local Surrey Targeting
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage targeted towns across Surrey for AI Nextdoor posts, brand validation, and community monitoring.
          </p>
        </div>
        {canEdit && (
          <button
            type="button"
            onClick={() => void handleSaveLocations([...DEFAULT_SURREY_LOCATIONS])}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Restore 17 Default Surrey Towns
          </button>
        )}
      </div>

      {feedbackBanner}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        {canEdit && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = newLocationInput.trim();
              if (!clean) return;
              if (locationsList.some((l) => l.toLowerCase() === clean.toLowerCase())) {
                setErrorMsg(`"${clean}" is already included.`);
                return;
              }
              const next = [...locationsList, clean];
              setNewLocationInput('');
              void handleSaveLocations(next);
            }}
            className="flex flex-wrap items-center gap-3"
          >
            <input
              value={newLocationInput}
              onChange={(e) => setNewLocationInput(e.target.value)}
              placeholder="Add Surrey town or village (e.g. Oxshott, Ashtead, Sunningdale)"
              className="flex-1 min-w-[260px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-900 hover:bg-emerald-800 text-white"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Target Location</span>
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {locationsList.map((loc) => {
            const postCountForLoc = posts.filter(
              (p) => p.neighbourhood.toLowerCase() === loc.toLowerCase()
            ).length;
            return (
              <div
                key={loc}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 dark:text-lime-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{loc}</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-400">
                      {postCountForLoc} post{postCountForLoc === 1 ? '' : 's'}
                    </div>
                  </div>
                </div>
                {canEdit && locationsList.length > 1 && (
                  <button
                    type="button"
                    onClick={() => void handleSaveLocations(locationsList.filter((l) => l !== loc))}
                    className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                    title={`Remove ${loc}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
