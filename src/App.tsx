import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  MapPin,
  FileText,
  Sparkles,
  MessageSquare,
  Radar,
  Calendar,
  Briefcase,
  BarChart3,
  Users,
  Sliders,
  ScrollText,
  Plug,
  Settings,
  Bell,
  Sun,
  Moon,
  Menu,
  X,
  LogOut,
  Link2,
  BookOpen,
  Images,
  Layers,
  CheckSquare,
  History,
  Send,
  Trees,
  Camera,
} from 'lucide-react';
import { AccountsIntegrationsView } from './components/AccountsIntegrationsView';
import { AnalyticsReportsView } from './components/AnalyticsReportsView';
import { AuthGate } from './components/AuthGate';
import { AutomationSettingsView } from './components/AutomationSettingsView';
import { CalendarView } from './components/CalendarView';
import { CommentsRepliesView } from './components/CommentsRepliesView';
import { DashboardView } from './components/DashboardView';
import { LeadsView } from './components/LeadsView';
import { AvatarPickerControl, MemberAvatar } from './components/MemberAvatar';
import { MonitoringView } from './components/MonitoringView';
import { PostsAndGeneratorView } from './components/PostsAndGeneratorView';
import { SurreyOakAnalyticsView } from './components/SurreyOakAnalyticsView';
import { SurreyOakImageLibraryView } from './components/SurreyOakImageLibraryView';
import { SurreyOakMarketingView } from './components/SurreyOakMarketingView';
import { SurreyOakPublishingViews } from './components/SurreyOakPublishingViews';
import { TeamActivityView } from './components/TeamActivityView';
import { apiFetch, formatBritishDateTime, setAuthToken, SURREY_OAK_PROFILE_ID } from './lib/api';
import type {
  AutomationGlobalSettings,
  AutomationLogItem,
  AutomationModule,
  BusinessKnowledgeBase,
  BusinessProfile,
  CommentQueueItem,
  DashboardSummary,
  IncomingReply,
  LeadItem,
  MonitoredDiscussion,
  MonitoringConfig,
  NextdoorAccount,
  NotificationItem,
  PortfolioImageItem,
  PostItem,
  TeamMember,
} from './types';

type NavKey =
  | 'surrey-overview'
  | 'surrey-nextdoor-account'
  | 'surrey-ai-generator'
  | 'surrey-auto-publishing'
  | 'surrey-calendar'
  | 'surrey-approval-centre'
  | 'surrey-image-library'
  | 'surrey-service-categories'
  | 'surrey-local-targeting'
  | 'surrey-publishing-history'
  | 'surrey-analytics'
  | 'surrey-knowledge-base'
  | 'surrey-automation-settings'
  | 'dashboard'
  | 'nextdoor-accounts'
  | 'posts'
  | 'ai-generator'
  | 'comments-replies'
  | 'monitoring'
  | 'calendar'
  | 'leads'
  | 'analytics'
  | 'team'
  | 'automation-settings'
  | 'activity-logs'
  | 'integrations'
  | 'general-settings';

const SURREY_OAK_NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'surrey-overview', label: 'Business Overview', icon: Trees },
  { key: 'surrey-nextdoor-account', label: 'Nextdoor Account', icon: Link2 },
  { key: 'surrey-ai-generator', label: 'AI Post Generator', icon: Sparkles },
  { key: 'surrey-auto-publishing', label: 'Automatic Publishing', icon: Send },
  { key: 'surrey-calendar', label: 'Content Calendar', icon: Calendar },
  { key: 'surrey-approval-centre', label: 'Post Approval Centre', icon: CheckSquare },
  { key: 'surrey-image-library', label: 'Image Library', icon: Images },
  { key: 'surrey-service-categories', label: 'Service Categories', icon: Layers },
  { key: 'surrey-local-targeting', label: 'Local Targeting', icon: MapPin },
  { key: 'surrey-publishing-history', label: 'Publishing History', icon: History },
  { key: 'surrey-analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { key: 'surrey-knowledge-base', label: 'Business Knowledge Base', icon: BookOpen },
  { key: 'surrey-automation-settings', label: 'Automation Settings', icon: Sliders },
];

const NAV_ITEMS: Array<{ key: NavKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'nextdoor-accounts', label: 'Nextdoor Accounts', icon: MapPin },
  { key: 'posts', label: 'Posts', icon: FileText },
  { key: 'ai-generator', label: 'AI Content Generator', icon: Sparkles },
  { key: 'comments-replies', label: 'Comments & Replies', icon: MessageSquare },
  { key: 'monitoring', label: 'Community Monitoring', icon: Radar },
  { key: 'calendar', label: 'Content Calendar', icon: Calendar },
  { key: 'leads', label: 'Lead Management', icon: Briefcase },
  { key: 'analytics', label: 'Analytics & Reports', icon: BarChart3 },
  { key: 'team', label: 'Team Management', icon: Users },
  { key: 'automation-settings', label: 'Automation Settings', icon: Sliders },
  { key: 'activity-logs', label: 'Activity Logs', icon: ScrollText },
  { key: 'integrations', label: 'Integrations', icon: Plug },
  { key: 'general-settings', label: 'General Settings', icon: Settings },
];

const ALL_NAV_ITEMS = [...SURREY_OAK_NAV_ITEMS, ...NAV_ITEMS];

export default function App() {
  const [authStatus, setAuthStatus] = useState<{
    checked: boolean;
    requiresSetup: boolean;
    hasEnvPasscode: boolean;
    defaultAdminName: string;
    defaultAdminEmail: string;
  }>({
    checked: false,
    requiresSetup: false,
    hasEnvPasscode: false,
    defaultAdminName: '',
    defaultAdminEmail: '',
  });
  const [currentUser, setCurrentUser] = useState<TeamMember | null>(null);
  const [activeNav, setActiveNav] = useState<NavKey>('surrey-overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [connectWizardSignal, setConnectWizardSignal] = useState(0);
  const [preselectedImage, setPreselectedImage] = useState<PortfolioImageItem | null>(null);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [avatarDraft, setAvatarDraft] = useState('');
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [savingAvatar, setSavingAvatar] = useState(false);

  // Domain State
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [profiles, setProfiles] = useState<BusinessProfile[]>([]);
  const [accounts, setAccounts] = useState<NextdoorAccount[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [monitoringConfig, setMonitoringConfig] = useState<MonitoringConfig | null>(null);
  const [discussions, setDiscussions] = useState<MonitoredDiscussion[]>([]);
  const [comments, setComments] = useState<CommentQueueItem[]>([]);
  const [replies, setReplies] = useState<IncomingReply[]>([]);
  const [leads, setLeads] = useState<LeadItem[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const [automationModules, setAutomationModules] = useState<AutomationModule[]>([]);
  const [globalSettings, setGlobalSettings] = useState<AutomationGlobalSettings | null>(null);
  const [logs, setLogs] = useState<AutomationLogItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Surrey OAK dedicated state (always stays in sync for SURREY OAK MARKETING views)
  const [surreyProfile, setSurreyProfile] = useState<BusinessProfile | null>(null);
  const [surreyKnowledgeBase, setSurreyKnowledgeBase] = useState<BusinessKnowledgeBase | null>(null);
  const [surreyImages, setSurreyImages] = useState<PortfolioImageItem[]>([]);
  const [surreyPosts, setSurreyPosts] = useState<PostItem[]>([]);
  const [surreyAccounts, setSurreyAccounts] = useState<NextdoorAccount[]>([]);
  const [surreyLeads, setSurreyLeads] = useState<LeadItem[]>([]);
  const [surreySummary, setSurreySummary] = useState<DashboardSummary | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{
          requiresSetup: boolean;
          hasEnvPasscode: boolean;
          authenticated: boolean;
          user: TeamMember | null;
          defaultAdminName: string;
          defaultAdminEmail: string;
        }>('/api/auth/status');
        setAuthStatus({
          checked: true,
          requiresSetup: res.requiresSetup,
          hasEnvPasscode: res.hasEnvPasscode,
          defaultAdminName: res.defaultAdminName,
          defaultAdminEmail: res.defaultAdminEmail,
        });
        if (res.authenticated && res.user) {
          setCurrentUser(res.user);
        }
      } catch {
        setAuthStatus((prev) => ({ ...prev, checked: true }));
      }
    })();
  }, []);

  const refreshWorkspace = useCallback(async (silent = false) => {
    if (!silent) {
      setLoadingData(true);
    }
    try {
      const surreyQuery = `?profileId=${encodeURIComponent(SURREY_OAK_PROFILE_ID)}`;

      const [
        profilesData,
        summaryData,
        accountsData,
        postsData,
        monitoringData,
        commentsData,
        repliesData,
        leadsData,
        teamData,
        automationsData,
        logsData,
        notifsData,
        surreyKbData,
        surreyImagesData,
      ] = await Promise.all([
        apiFetch<BusinessProfile[]>('/api/business-profiles'),
        apiFetch<DashboardSummary>(`/api/dashboard/summary${surreyQuery}`),
        apiFetch<NextdoorAccount[]>(`/api/nextdoor-accounts${surreyQuery}`),
        apiFetch<PostItem[]>(`/api/posts${surreyQuery}`),
        apiFetch<{ config: MonitoringConfig | null; discussions: MonitoredDiscussion[] }>(`/api/monitoring${surreyQuery}`),
        apiFetch<CommentQueueItem[]>(`/api/comments${surreyQuery}`),
        apiFetch<IncomingReply[]>(`/api/replies${surreyQuery}`),
        apiFetch<LeadItem[]>(`/api/leads${surreyQuery}`),
        apiFetch<TeamMember[]>('/api/team'),
        apiFetch<{ modules: AutomationModule[]; settings: AutomationGlobalSettings }>('/api/automations'),
        apiFetch<AutomationLogItem[]>('/api/logs'),
        apiFetch<NotificationItem[]>('/api/notifications'),
        apiFetch<{ profile: BusinessProfile; knowledgeBase: BusinessKnowledgeBase }>('/api/surrey-oak/knowledge-base').catch(() => null),
        apiFetch<PortfolioImageItem[]>('/api/surrey-oak/images').catch(() => [] as PortfolioImageItem[]),
      ]);

      setProfiles(profilesData);
      setSummary(summaryData);
      setAccounts(accountsData);
      setPosts(postsData);
      setMonitoringConfig(monitoringData.config);
      setDiscussions(monitoringData.discussions);
      setComments(commentsData);
      setReplies(repliesData);
      setLeads(leadsData);
      setTeamMembers(teamData);
      setAutomationModules(automationsData.modules);
      setGlobalSettings(automationsData.settings);
      setLogs(logsData);
      setNotifications(notifsData);

      if (surreyKbData) {
        setSurreyProfile(surreyKbData.profile);
        setSurreyKnowledgeBase(surreyKbData.knowledgeBase);
      } else {
        setSurreyProfile(profilesData[0] ?? null);
      }
      setSurreyImages(surreyImagesData);
      setSurreySummary(summaryData);
      setSurreyAccounts(accountsData);
      setSurreyPosts(postsData);
      setSurreyLeads(leadsData);
    } catch {
      if (!silent) {
        // Initial load errors are surfaced within child views on user action
      }
    } finally {
      if (!silent) {
        setLoadingData(false);
      }
    }
  }, []);

  useEffect(() => {
    if (currentUser?.id) {
      void refreshWorkspace();
    }
  }, [currentUser?.id, refreshWorkspace]);

  useEffect(() => {
    if (!currentUser) return;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshWorkspace(true);
      }
    }, 30000);
    const onFocus = () => {
      void refreshWorkspace(true);
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [currentUser, refreshWorkspace]);

  function handleOpenConnectNextdoor() {
    setActiveNav((prev) => (prev.startsWith('surrey-') ? 'surrey-nextdoor-account' : 'nextdoor-accounts'));
    setConnectWizardSignal((s) => s + 1);
  }

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setCurrentUser(null);
    try {
      const status = await apiFetch<{
        requiresSetup: boolean;
        hasEnvPasscode: boolean;
        defaultAdminName: string;
        defaultAdminEmail: string;
      }>('/api/auth/status');
      setAuthStatus({
        checked: true,
        requiresSetup: status.requiresSetup,
        hasEnvPasscode: status.hasEnvPasscode,
        defaultAdminName: status.defaultAdminName,
        defaultAdminEmail: status.defaultAdminEmail,
      });
    } catch {
      setAuthStatus((prev) => ({ ...prev, checked: true }));
    }
  }

  async function handleMarkAllNotifsRead() {
    try {
      await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore transient network errors
    }
  }

  async function handleClickNotification(notif: NotificationItem) {
    try {
      await apiFetch(`/api/notifications/${notif.id}/read`, { method: 'PUT' });
      setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)));
    } catch {
      // ignore transient network errors
    }
    setNotifOpen(false);
    const target = notif.targetSection as NavKey;
    if (ALL_NAV_ITEMS.some((i) => i.key === target)) {
      setActiveNav(target);
    }
  }

  if (!authStatus.checked) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500">
        Loading workspace...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthGate
        requiresSetup={authStatus.requiresSetup}
        hasEnvPasscode={authStatus.hasEnvPasscode}
        defaultAdminName={authStatus.defaultAdminName}
        defaultAdminEmail={authStatus.defaultAdminEmail}
        onAuthenticated={(user) => setCurrentUser(user)}
      />
    );
  }

  const activeUser = teamMembers.find((m) => m.id === currentUser.id) ?? currentUser;
  const activeProfile = surreyProfile ?? profiles[0] ?? null;

  function openAvatarModal() {
    setAvatarDraft(activeUser.avatarUrl ?? '');
    setAvatarError(null);
    setAvatarModalOpen(true);
  }

  async function handleSaveAvatar(e: React.FormEvent) {
    e.preventDefault();
    setSavingAvatar(true);
    setAvatarError(null);
    try {
      const updated = await apiFetch<TeamMember>('/api/auth/me/avatar', {
        method: 'PUT',
        body: JSON.stringify({ avatarUrl: avatarDraft.trim() }),
      });
      setCurrentUser(updated);
      setTeamMembers((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setAvatarModalOpen(false);
      void refreshWorkspace(true);
    } catch (err) {
      setAvatarError(err instanceof Error ? err.message : 'Unable to update profile image.');
    } finally {
      setSavingAvatar(false);
    }
  }

  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const activeNavMeta = ALL_NAV_ITEMS.find((i) => i.key === activeNav) ?? ALL_NAV_ITEMS[0];
  const surreyPendingApprovalCount = surreyPosts.filter((p) => p.status === 'awaiting_approval').length;
  const connectedAccountCount = accounts.filter(
    (a) => a.status === 'connected' || a.status === 'assisted_mode'
  ).length;
  const reauthAccountCount = accounts.filter((a) => a.status === 'needs_reauth').length;
  const failedAccountCount = accounts.filter((a) => a.status === 'connection_failed').length;
  const pausedAccountCount = accounts.filter((a) => a.status === 'paused').length;
  const accountHealthDotClass =
    failedAccountCount > 0
      ? 'bg-red-600 dark:bg-red-500'
      : reauthAccountCount > 0 || pausedAccountCount > 0
        ? 'bg-amber-500 dark:bg-amber-400'
        : connectedAccountCount > 0
          ? 'bg-emerald-600 dark:bg-emerald-500'
          : 'bg-slate-400 dark:bg-slate-600';
  const accountHealthTitle =
    failedAccountCount > 0
      ? `${failedAccountCount} connection failed`
      : reauthAccountCount > 0
        ? `${reauthAccountCount} needs re-authentication`
        : pausedAccountCount > 0
          ? `${pausedAccountCount} paused, ${connectedAccountCount} active`
          : `${connectedAccountCount} active`;

  return (
    <div className="min-h-screen bg-[#f6f5f0] dark:bg-[#0c1210] text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-stone-200/90 dark:border-slate-800 bg-white dark:bg-[#111916]">
        <div className="h-16 px-5 flex items-center gap-3 border-b border-stone-200/80 dark:border-slate-800 shrink-0">
          <img
            src={activeProfile?.logoUrl || '/src/assets/images/surrey_oak_logo_1796382768769.jpg'}
            alt="Surrey OAK Landscapes"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded-lg object-cover border border-stone-200 dark:border-slate-700 shrink-0"
          />
          <div className="min-w-0">
            <span className="block text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap truncate">
              Surrey OAK Landscapes
            </span>
            <span className="block text-[11px] font-medium text-emerald-800 dark:text-emerald-400 truncate">
              Camberley · Surrey
            </span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {/* Dedicated Surrey OAK Marketing Section */}
          <div className="space-y-0.5">
            <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-tight text-emerald-900 dark:text-emerald-400">
              Surrey OAK Marketing
            </div>
            {SURREY_OAK_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setActiveNav(item.key)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg surface-transition whitespace-nowrap ${
                    active
                      ? 'bg-[#144530] text-white dark:bg-emerald-900/85 dark:text-emerald-50'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-stone-100/90 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-200' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'surrey-nextdoor-account' && (
                    <span className={`inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums ${active ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'}`}>
                      <span
                        aria-hidden="true"
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          surreyAccounts.some((a) => a.status === 'connection_failed')
                            ? 'bg-red-500'
                            : surreyAccounts.some((a) => a.status === 'needs_reauth' || a.status === 'paused')
                              ? 'bg-amber-400'
                              : surreyAccounts.length > 0
                                ? 'bg-emerald-400'
                                : 'bg-slate-400'
                        }`}
                      />
                      <span>{surreyAccounts.length}</span>
                    </span>
                  )}
                  {item.key === 'surrey-approval-centre' && surreyPendingApprovalCount > 0 && (
                    <span
                      className={`text-[11px] font-mono tabular-nums font-semibold ${
                        active ? 'text-amber-200' : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {surreyPendingApprovalCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Existing Workspace & Community Automation Modules */}
          <div className="space-y-0.5 pt-3 border-t border-stone-200/70 dark:border-slate-800">
            <div className="px-3 pb-1.5 text-[11px] font-semibold tracking-tight text-slate-500 dark:text-slate-400">
              Workspace &amp; Engagement
            </div>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => setActiveNav(item.key)}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg surface-transition whitespace-nowrap ${
                    active
                      ? 'bg-stone-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-stone-100/80 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-800 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.key === 'nextdoor-accounts' && (
                    <span
                      title={accountHealthTitle}
                      className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400"
                    >
                      <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${accountHealthDotClass}`} />
                      <span>{connectedAccountCount}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="p-4 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={openAvatarModal}
            title={activeUser.avatarUrl ? 'Change or remove profile photo' : 'Add profile photo'}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg p-1.5 -m-1.5 hover:bg-stone-100 dark:hover:bg-slate-800/70 surface-transition group"
          >
            <div className="relative shrink-0">
              <MemberAvatar name={activeUser.name} avatarUrl={activeUser.avatarUrl} sizeClass="w-8 h-8" textClass="text-xs" />
              <span className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-700 flex items-center justify-center text-slate-500 group-hover:text-emerald-800 dark:group-hover:text-emerald-400">
                <Camera className="w-2 h-2" />
              </span>
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{activeUser.name}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{activeUser.role}</div>
            </div>
          </button>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-stone-100 dark:hover:bg-slate-800 shrink-0 surface-transition"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-[#111916] h-full border-r border-stone-200 dark:border-slate-800 flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <img
                  src={activeProfile?.logoUrl || '/src/assets/images/surrey_oak_logo_1796382768769.jpg'}
                  alt="Surrey OAK Landscapes"
                  referrerPolicy="no-referrer"
                  className="w-6 h-6 rounded-md object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                />
                <span className="text-sm font-bold text-slate-900 dark:text-white truncate">Surrey OAK Landscapes</span>
              </div>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1 text-slate-500">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
              <div className="space-y-0.5">
                <div className="px-3 pb-1 text-[11px] font-semibold tracking-tight text-emerald-900 dark:text-emerald-400">
                  Surrey OAK Marketing
                </div>
                {SURREY_OAK_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setActiveNav(item.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-xs font-medium rounded-lg ${
                        active
                          ? 'bg-[#144530] text-white'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-200' : ''}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-0.5 pt-2 border-t border-stone-200/70 dark:border-slate-800">
                <div className="px-3 pb-1 text-[11px] font-semibold tracking-tight text-slate-500 dark:text-slate-400">
                  Workspace &amp; Engagement
                </div>
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.key}
                      onClick={() => {
                        setActiveNav(item.key);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 text-xs font-medium rounded-lg ${
                        activeNav === item.key
                          ? 'bg-stone-100 dark:bg-slate-800 text-slate-900 dark:text-white font-semibold'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.key === 'nextdoor-accounts' && (
                        <span className="inline-flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${accountHealthDotClass}`} />
                          <span>{connectedAccountCount}</span>
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </nav>
            <div className="p-4 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  openAvatarModal();
                }}
                title={activeUser.avatarUrl ? 'Change or remove profile photo' : 'Add profile photo'}
                className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-lg p-1 -m-1 hover:bg-stone-100 dark:hover:bg-slate-800/70 transition-colors"
              >
                <MemberAvatar name={activeUser.name} avatarUrl={activeUser.avatarUrl} sizeClass="w-8 h-8" textClass="text-xs" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{activeUser.name}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{activeUser.role}</div>
                </div>
              </button>
              <button
                onClick={handleLogout}
                title="Sign out"
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left, Concise Actions on Right */}
        <header className="sticky top-0 z-30 h-16 bg-white/90 dark:bg-[#111916]/90 backdrop-blur border-b border-stone-200/90 dark:border-slate-800 px-5 sm:px-7 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300"
              aria-label="Open navigation"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">
                {activeProfile?.name ?? 'Surrey OAK Landscapes'}
              </span>
              <span className="text-stone-300 dark:text-slate-700 hidden sm:inline">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-white truncate">{activeNavMeta.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {(failedAccountCount > 0 || reauthAccountCount > 0) && (
              <button
                onClick={() => setActiveNav('nextdoor-accounts')}
                title="View Nextdoor account health"
                className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border surface-transition whitespace-nowrap ${
                  failedAccountCount > 0
                    ? 'border-red-200 dark:border-red-900/80 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
                    : 'border-amber-200 dark:border-amber-900/80 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    failedAccountCount > 0 ? 'bg-red-600 dark:bg-red-500' : 'bg-amber-500 dark:bg-amber-400'
                  }`}
                />
                <span>
                  {failedAccountCount > 0
                    ? `${failedAccountCount} Connection Failed`
                    : `${reauthAccountCount} Needs Re-auth`}
                </span>
              </button>
            )}
            {activeUser.permissions.canEditProfile && (
              <button
                onClick={handleOpenConnectNextdoor}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#144530] hover:bg-[#1a583d] text-white surface-transition whitespace-nowrap"
              >
                <Link2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Connect Nextdoor</span>
                <span className="sm:hidden">Connect</span>
              </button>
            )}

            <button
              onClick={() => setIsDark(!isDark)}
              aria-label="Toggle colour theme"
              className="p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 surface-transition"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen(!notifOpen)}
                aria-label="Open notifications"
                className="relative p-2 rounded-lg border border-stone-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-stone-100 dark:hover:bg-slate-800 surface-transition"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1.5 min-w-[18px] h-[18px] rounded-full bg-[#144530] text-white text-[10px] font-mono font-semibold flex items-center justify-center">
                    {unreadNotifCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#111916] border border-stone-200 dark:border-slate-800 rounded-xl shadow-lg z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-stone-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      Notifications ({unreadNotifCount} unread)
                    </span>
                    <button
                      onClick={handleMarkAllNotifsRead}
                      className="text-[11px] font-medium text-emerald-800 dark:text-emerald-400 hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-stone-100 dark:divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-xs text-slate-500">No notifications.</div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          onClick={() => handleClickNotification(n)}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors ${
                            !n.read ? 'bg-emerald-50/40 dark:bg-emerald-950/20' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-white">{n.title}</span>
                            <span className="font-mono text-[10px] text-slate-400 shrink-0">
                              {formatBritishDateTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-7 lg:p-9 max-w-[1460px] w-full mx-auto">
          {/* SURREY OAK MARKETING Views */}
          {(activeNav === 'surrey-overview' ||
            activeNav === 'surrey-nextdoor-account' ||
            activeNav === 'surrey-knowledge-base' ||
            activeNav === 'surrey-service-categories' ||
            activeNav === 'surrey-local-targeting') && (
            <SurreyOakMarketingView
              section={
                activeNav === 'surrey-overview'
                  ? 'overview'
                  : activeNav === 'surrey-nextdoor-account'
                    ? 'nextdoor-account'
                    : activeNav === 'surrey-knowledge-base'
                      ? 'knowledge-base'
                      : activeNav === 'surrey-service-categories'
                        ? 'service-categories'
                        : 'local-targeting'
              }
              profile={surreyProfile}
              knowledgeBase={surreyKnowledgeBase}
              summary={surreySummary}
              accounts={surreyAccounts}
              posts={surreyPosts}
              leads={surreyLeads}
              images={surreyImages}
              globalSettings={globalSettings}
              currentUser={activeUser}
              onNavigate={(nav) => setActiveNav(nav as NavKey)}
              onOpenConnectWizard={() => {
                setActiveNav('nextdoor-accounts');
                setConnectWizardSignal((s) => s + 1);
              }}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {(activeNav === 'surrey-ai-generator' ||
            activeNav === 'surrey-auto-publishing' ||
            activeNav === 'surrey-approval-centre' ||
            activeNav === 'surrey-publishing-history') && (
            <SurreyOakPublishingViews
              section={
                activeNav === 'surrey-ai-generator'
                  ? 'ai-generator'
                  : activeNav === 'surrey-auto-publishing'
                    ? 'auto-publishing'
                    : activeNav === 'surrey-approval-centre'
                      ? 'approval-centre'
                      : 'publishing-history'
              }
              profile={surreyProfile}
              knowledgeBase={surreyKnowledgeBase}
              accounts={surreyAccounts}
              posts={surreyPosts}
              images={surreyImages}
              globalSettings={globalSettings}
              currentUser={activeUser}
              preselectedImage={preselectedImage}
              onClearPreselectedImage={() => setPreselectedImage(null)}
              onRefresh={() => refreshWorkspace()}
              onNavigate={(nav) => setActiveNav(nav as NavKey)}
            />
          )}

          {activeNav === 'surrey-image-library' && (
            <SurreyOakImageLibraryView
              images={surreyImages}
              locations={surreyProfile?.serviceAreas ?? []}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
              onUseInGenerator={(img) => {
                setPreselectedImage(img);
                setActiveNav('surrey-ai-generator');
              }}
            />
          )}

          {activeNav === 'surrey-calendar' && (
            <CalendarView
              posts={surreyPosts}
              comments={comments.filter((c) => c.businessProfileId === SURREY_OAK_PROFILE_ID)}
              globalSettings={globalSettings}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'surrey-analytics' && (
            <SurreyOakAnalyticsView
              summary={surreySummary}
              posts={surreyPosts}
              leads={surreyLeads}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'surrey-automation-settings' && (
            <AutomationSettingsView
              modules={automationModules}
              globalSettings={globalSettings}
              logs={logs}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {/* Preserved Existing Workspace Views */}
          {activeNav === 'dashboard' && (
            <DashboardView
              summary={summary}
              posts={posts}
              leads={leads}
              loading={loadingData && !summary}
              onNavigate={(sec) => setActiveNav(sec as NavKey)}
            />
          )}

          {activeNav === 'posts' && (
            <PostsAndGeneratorView
              mode="posts"
              posts={posts}
              accounts={accounts}
              activeProfile={activeProfile}
              knowledgeBase={surreyKnowledgeBase}
              images={surreyImages}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
              onOpenConnectNextdoor={handleOpenConnectNextdoor}
            />
          )}

          {activeNav === 'ai-generator' && (
            <PostsAndGeneratorView
              mode="generator"
              posts={posts}
              accounts={accounts}
              activeProfile={activeProfile}
              knowledgeBase={surreyKnowledgeBase}
              images={surreyImages}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
              onOpenConnectNextdoor={handleOpenConnectNextdoor}
            />
          )}

          {activeNav === 'comments-replies' && (
            <CommentsRepliesView
              comments={comments}
              replies={replies}
              posts={posts}
              globalSettings={globalSettings}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'monitoring' && (
            <MonitoringView
              config={monitoringConfig}
              discussions={discussions}
              activeProfile={activeProfile}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'calendar' && (
            <CalendarView
              posts={posts}
              comments={comments}
              globalSettings={globalSettings}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'leads' && (
            <LeadsView
              leads={leads}
              teamMembers={teamMembers}
              activeProfile={activeProfile}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'analytics' && (
            <AnalyticsReportsView summary={summary} posts={posts} leads={leads} />
          )}

          {activeNav === 'nextdoor-accounts' && (
            <AccountsIntegrationsView
              mode="accounts"
              profiles={profiles}
              accounts={accounts}
              currentUser={activeUser}
              isDark={isDark}
              connectWizardSignal={connectWizardSignal}
              onToggleTheme={() => setIsDark(!isDark)}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'integrations' && (
            <AccountsIntegrationsView
              mode="integrations"
              profiles={profiles}
              accounts={accounts}
              currentUser={activeUser}
              isDark={isDark}
              connectWizardSignal={connectWizardSignal}
              onToggleTheme={() => setIsDark(!isDark)}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'general-settings' && (
            <AccountsIntegrationsView
              mode="settings"
              profiles={profiles}
              accounts={accounts}
              currentUser={activeUser}
              isDark={isDark}
              connectWizardSignal={connectWizardSignal}
              onToggleTheme={() => setIsDark(!isDark)}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'automation-settings' && (
            <AutomationSettingsView
              modules={automationModules}
              globalSettings={globalSettings}
              logs={logs}
              currentUser={activeUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'team' && (
            <TeamActivityView
              mode="team"
              teamMembers={teamMembers}
              logs={logs}
              currentUser={activeUser}
              onUserChanged={setCurrentUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}

          {activeNav === 'activity-logs' && (
            <TeamActivityView
              mode="logs"
              teamMembers={teamMembers}
              logs={logs}
              currentUser={activeUser}
              onUserChanged={setCurrentUser}
              onRefresh={() => refreshWorkspace()}
            />
          )}
        </main>
      </div>

      {avatarModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveAvatar}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Profile Photo</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Upload a custom photo or paste a public HTTPS image URL for {activeUser.name}.
              </p>
            </div>

            {avatarError && (
              <div className="px-3 py-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {avatarError}
              </div>
            )}

            <AvatarPickerControl
              name={activeUser.name}
              value={avatarDraft}
              onChange={setAvatarDraft}
              onError={setAvatarError}
              label="Account Image"
            />

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAvatarModalOpen(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAvatar}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white"
              >
                {savingAvatar ? 'Saving...' : 'Save Photo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
