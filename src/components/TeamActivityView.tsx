import React, { useState } from 'react';
import {
  UserPlus,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Clock,
  KeyRound,
  Trash2,
  Eye,
  EyeOff,
  Wand2,
  Copy,
  Check,
  Pencil,
  ShieldCheck,
} from 'lucide-react';
import { apiFetch, copyTextToClipboard, formatBritishDateTime, setAuthToken, TEAM_ROLES } from '../lib/api';
import { AvatarPickerControl, MemberAvatar } from './MemberAvatar';
import type { AutomationLogItem, RolePermissions, TeamMember, TeamRole } from '../types';

interface TeamActivityViewProps {
  mode: 'team' | 'logs';
  teamMembers: TeamMember[];
  logs: AutomationLogItem[];
  currentUser: TeamMember;
  onUserChanged: (user: TeamMember) => void;
  onRefresh: () => Promise<void>;
}

const PERM_LABELS: Array<{ key: keyof RolePermissions; label: string }> = [
  { key: 'canGenerateAI', label: 'AI Generate' },
  { key: 'canApprove', label: 'Approve' },
  { key: 'canPublish', label: 'Publish' },
  { key: 'canManageAutomations', label: 'Automations' },
  { key: 'canManageLeads', label: 'Leads CRM' },
  { key: 'canManageTeam', label: 'Team RBAC' },
  { key: 'canEditProfile', label: 'Profiles' },
];

const ROLE_PRESETS: Record<TeamRole, RolePermissions> = {
  'Super Administrator': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: true,
    canManageLeads: true,
    canManageTeam: true,
    canEditProfile: true,
  },
  'Marketing Manager': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: true,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: true,
  },
  'Content Creator': {
    canPublish: false,
    canApprove: false,
    canGenerateAI: true,
    canManageAutomations: false,
    canManageLeads: false,
    canManageTeam: false,
    canEditProfile: false,
  },
  'Community Manager': {
    canPublish: true,
    canApprove: true,
    canGenerateAI: true,
    canManageAutomations: false,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: false,
  },
  'Sales Team': {
    canPublish: false,
    canApprove: false,
    canGenerateAI: false,
    canManageAutomations: false,
    canManageLeads: true,
    canManageTeam: false,
    canEditProfile: false,
  },
  Viewer: {
    canPublish: false,
    canApprove: false,
    canGenerateAI: false,
    canManageAutomations: false,
    canManageLeads: false,
    canManageTeam: false,
    canEditProfile: false,
  },
};

const ROLE_DESCRIPTIONS: Record<TeamRole, string> = {
  'Super Administrator': 'Full access to all system modules, Nextdoor accounts, automations, and team administration.',
  'Marketing Manager': 'Manages profiles, AI generation, approvals, publishing, automations, and leads.',
  'Content Creator': 'Generates AI posts and drafts for review without publishing or admin privileges.',
  'Community Manager': 'Generates, approves, and publishes posts/comments and handles lead enquiries.',
  'Sales Team': 'Manages customer leads, follow-ups, and CRM notes.',
  Viewer: 'Read-only access to dashboards, analytics, and activity logs.',
};

function generateStrongPassword(length = 12): string {
  const charset = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => charset[b % charset.length]).join('');
}

export function TeamActivityView({
  mode,
  teamMembers,
  logs,
  currentUser,
  onUserChanged,
  onRefresh,
}: TeamActivityViewProps) {
  const isSuperAdmin = currentUser.role === 'Super Administrator';
  const assignableRoles = isSuperAdmin
    ? TEAM_ROLES
    : TEAM_ROLES.filter((r) => r !== 'Super Administrator');

  // Create Account Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createRole, setCreateRole] = useState<TeamRole>('Marketing Manager');
  const [createPermissions, setCreatePermissions] = useState<RolePermissions>({ ...ROLE_PRESETS['Marketing Manager'] });
  const [createPassword, setCreatePassword] = useState('');
  const [createAvatarUrl, setCreateAvatarUrl] = useState('');
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [creatingAccount, setCreatingAccount] = useState(false);

  // One-time credential handoff card after creating an account
  const [createdCredentials, setCreatedCredentials] = useState<{
    name: string;
    email: string;
    role: TeamRole;
    password: string;
  } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);

  // Edit Account Modal State
  const [editingMember, setEditingMember] = useState<TeamMember | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<TeamRole>('Marketing Manager');
  const [editStatus, setEditStatus] = useState<'active' | 'invited' | 'disabled'>('active');
  const [editAvatarUrl, setEditAvatarUrl] = useState('');
  const [editPermissions, setEditPermissions] = useState<RolePermissions>({ ...ROLE_PRESETS['Marketing Manager'] });
  const [savingEdit, setSavingEdit] = useState(false);

  // Password Reset Modal State
  const [passwordMember, setPasswordMember] = useState<TeamMember | null>(null);
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);

  const [logStatusFilter, setLogStatusFilter] = useState<'all' | 'success' | 'warning' | 'error' | 'skipped'>('all');
  const [logSearch, setLogSearch] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  function openCreateAccountModal() {
    setFeedback(null);
    setCreateName('');
    setCreateEmail('');
    setCreateRole('Marketing Manager');
    setCreatePermissions({ ...ROLE_PRESETS['Marketing Manager'] });
    setCreatePassword('');
    setCreateAvatarUrl('');
    setShowCreatePassword(false);
    setShowCreateModal(true);
  }

  function handleCreateRoleSelect(nextRole: TeamRole) {
    setCreateRole(nextRole);
    setCreatePermissions({ ...ROLE_PRESETS[nextRole] });
  }

  function openEditMemberModal(member: TeamMember) {
    setFeedback(null);
    setEditingMember(member);
    setEditName(member.name);
    setEditEmail(member.email);
    setEditRole(member.role);
    setEditStatus(member.status);
    setEditAvatarUrl(member.avatarUrl ?? '');
    setEditPermissions({ ...member.permissions });
  }

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (createPassword.trim().length < 6) {
      setFeedback({ type: 'error', message: 'Password must be at least 6 characters long.' });
      return;
    }

    setCreatingAccount(true);
    try {
      const created = await apiFetch<TeamMember>('/api/team', {
        method: 'POST',
        body: JSON.stringify({
          name: createName.trim(),
          email: createEmail.trim(),
          role: createRole,
          password: createPassword.trim(),
          avatarUrl: createAvatarUrl.trim(),
          permissions: createPermissions,
        }),
      });
      setCreatedCredentials({
        name: created.name,
        email: created.email,
        role: created.role,
        password: createPassword.trim(),
      });
      setCopiedCredentials(false);
      setShowCreateModal(false);
      setCreateName('');
      setCreateEmail('');
      setCreatePassword('');
      setCreateAvatarUrl('');
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `Created account for ${created.name} (${created.role}). They can now sign in with their email and password.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to create team member account' });
    } finally {
      setCreatingAccount(false);
    }
  }

  async function handleSaveEditMember(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMember) return;
    setFeedback(null);
    setSavingEdit(true);
    try {
      const updated = await apiFetch<TeamMember>(`/api/team/${editingMember.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editName.trim(),
          email: editEmail.trim(),
          role: editRole,
          status: editStatus,
          avatarUrl: editAvatarUrl.trim(),
          permissions: editPermissions,
        }),
      });
      if (updated.id === currentUser.id) {
        onUserChanged(updated);
      }
      setEditingMember(null);
      await onRefresh();
      setFeedback({ type: 'success', message: `Updated account details for ${updated.name}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update team member' });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleRoleChange(member: TeamMember, nextRole: TeamRole) {
    setFeedback(null);
    try {
      const updated = await apiFetch<TeamMember>(`/api/team/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({ role: nextRole }),
      });
      if (updated.id === currentUser.id) {
        onUserChanged(updated);
      }
      await onRefresh();
      setFeedback({ type: 'success', message: `Updated ${member.name}'s role to ${nextRole}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update role' });
    }
  }

  async function handleStatusToggle(member: TeamMember) {
    setFeedback(null);
    const nextStatus = member.status === 'disabled' ? 'active' : 'disabled';
    try {
      await apiFetch(`/api/team/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: nextStatus }),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: `${member.name} account status set to ${nextStatus}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to change status' });
    }
  }

  async function handleSaveMemberPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!passwordMember) return;
    setFeedback(null);
    if (newMemberPassword.trim().length < 6) {
      setFeedback({ type: 'error', message: 'Password must be at least 6 characters long.' });
      return;
    }
    try {
      await apiFetch(`/api/team/${passwordMember.id}`, {
        method: 'PUT',
        body: JSON.stringify({ password: newMemberPassword.trim() }),
      });
      const updatedName = passwordMember.name;
      setPasswordMember(null);
      setNewMemberPassword('');
      setShowResetPassword(false);
      await onRefresh();
      setFeedback({ type: 'success', message: `Password updated for ${updatedName}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update password' });
    }
  }

  async function handleDeleteMember(member: TeamMember) {
    setFeedback(null);
    try {
      await apiFetch(`/api/team/${member.id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback({ type: 'success', message: `Removed ${member.name} from workspace.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to remove member' });
    }
  }

  async function handleTogglePermission(member: TeamMember, permKey: keyof RolePermissions) {
    setFeedback(null);
    const nextPerms: RolePermissions = {
      ...member.permissions,
      [permKey]: !member.permissions[permKey],
    };
    try {
      const updated = await apiFetch<TeamMember>(`/api/team/${member.id}`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: nextPerms }),
      });
      if (updated.id === currentUser.id) {
        onUserChanged(updated);
      }
      await onRefresh();
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update permissions' });
    }
  }

  async function handleSwitchPreviewMember(memberId: string) {
    setFeedback(null);
    try {
      const res = await apiFetch<{ token: string; user: TeamMember }>('/api/auth/switch-member', {
        method: 'POST',
        body: JSON.stringify({ memberId }),
      });
      setAuthToken(res.token);
      onUserChanged(res.user);
      setFeedback({ type: 'success', message: `Switched active session to ${res.user.name} (${res.user.role}).` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to switch member session' });
    }
  }

  async function handleCopyCredentials() {
    if (!createdCredentials) return;
    const text = [
      `Surrey OAK Landscapes Workspace Login`,
      `Name: ${createdCredentials.name}`,
      `Email: ${createdCredentials.email}`,
      `Role: ${createdCredentials.role}`,
      `Password: ${createdCredentials.password}`,
    ].join('\n');
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedCredentials(true);
      setTimeout(() => setCopiedCredentials(false), 2500);
    }
  }

  const filteredLogs = logs.filter((l) => {
    if (logStatusFilter !== 'all' && l.status !== logStatusFilter) return false;
    if (logSearch.trim()) {
      const q = logSearch.toLowerCase();
      return (
        l.action.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.actor.toLowerCase().includes(q) ||
        l.moduleKey.toLowerCase().includes(q)
      );
    }
    return true;
  });

  if (mode === 'logs') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Activity &amp; Audit Logs</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete audit trail of team member actions, AI generations, scheduler runs, and publishing errors.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['all', 'success', 'warning', 'error', 'skipped'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setLogStatusFilter(s)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize ${
                    logStatusFilter === s ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
            <input
              type="search"
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              placeholder="Search logs..."
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Module</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Details</th>
                  <th className="py-3 px-4">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filteredLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatBritishDateTime(l.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {l.moduleKey.replace(/_/g, ' ')}
                    </td>
                    <td className="py-3 px-4 font-medium whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {l.status === 'success' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        {l.status === 'warning' && <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                        {l.status === 'error' && <XCircle className="w-3.5 h-3.5 text-red-600" />}
                        {l.status === 'skipped' && <Clock className="w-3.5 h-3.5 text-slate-400" />}
                        <span className="text-slate-900 dark:text-white">{l.action}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 max-w-md">{l.details}</td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">{l.actor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  const activeCount = teamMembers.filter((m) => m.status === 'active').length;
  const loginReadyCount = teamMembers.filter((m) => m.hasPassword).length;
  const superAdminCount = teamMembers.filter((m) => m.role === 'Super Administrator' && m.status === 'active').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Team Management &amp; Access Control</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Create team member login accounts and assign role-based permissions. Signed in as{' '}
            <strong>{currentUser.name}</strong> ({currentUser.role}).
          </p>
        </div>

        {currentUser.permissions.canManageTeam && (
          <button
            onClick={openCreateAccountModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Create Team Account</span>
          </button>
        )}
      </div>

      {/* Team Overview Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Total Team Members</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {teamMembers.length}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Active Accounts</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {activeCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Login Ready (Password Set)</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {loginReadyCount}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">Super Administrators</div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
            {superAdminCount}
          </div>
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {createdCredentials && (
        <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              <ShieldCheck className="w-4 h-4" />
              <span>Team Account Ready — Share Sign-In Credentials</span>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              <strong>{createdCredentials.name}</strong> ({createdCredentials.role}) · Email:{' '}
              <span className="font-mono">{createdCredentials.email}</span> · Password:{' '}
              <span className="font-mono">{createdCredentials.password}</span>
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCredentials}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {copiedCredentials ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCredentials ? 'Copied' : 'Copy Login Details'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCreatedCredentials(null)}
              className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4">Member</th>
                <th className="py-3 px-4">Role</th>
                {PERM_LABELS.map((p) => (
                  <th key={p.key} className="py-3 px-2 text-center whitespace-nowrap">
                    {p.label}
                  </th>
                ))}
                <th className="py-3 px-4 text-right">Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {teamMembers.map((m) => {
                const canModifyRow =
                  currentUser.permissions.canManageTeam && (isSuperAdmin || m.role !== 'Super Administrator');
                return (
                  <tr key={m.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <MemberAvatar name={m.name} avatarUrl={m.avatarUrl} sizeClass="w-8 h-8" textClass="text-xs" />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                            <span>{m.name}</span>
                            {m.status === 'disabled' && <span className="text-[11px] font-medium text-red-600">(Disabled)</span>}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{m.email}</div>
                          <div className="text-[10px] mt-0.5">
                            {m.hasPassword ? (
                              <span className="text-emerald-700 dark:text-emerald-400">Login ready</span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400">Password not set</span>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <select
                        value={m.role}
                        disabled={!canModifyRow}
                        onChange={(e) => handleRoleChange(m, e.target.value as TeamRole)}
                        className="px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                      >
                        {(m.role === 'Super Administrator' && !isSuperAdmin ? TEAM_ROLES : assignableRoles).map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </td>
                    {PERM_LABELS.map((p) => (
                      <td key={p.key} className="py-3 px-2 text-center">
                        <input
                          type="checkbox"
                          checked={m.permissions[p.key]}
                          disabled={!canModifyRow}
                          onChange={() => handleTogglePermission(m, p.key)}
                          className="rounded text-emerald-700 cursor-pointer disabled:cursor-not-allowed"
                        />
                      </td>
                    ))}
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {isSuperAdmin && m.id !== currentUser.id && m.status !== 'disabled' && (
                          <button
                            onClick={() => handleSwitchPreviewMember(m.id)}
                            className="px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            Switch
                          </button>
                        )}
                        {canModifyRow && (
                          <>
                            <button
                              onClick={() => openEditMemberModal(m)}
                              title="Edit member details and permissions"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                setPasswordMember(m);
                                setNewMemberPassword('');
                                setShowResetPassword(false);
                              }}
                              title="Set or reset password"
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            {m.id !== currentUser.id && (
                              <>
                                <button
                                  onClick={() => handleStatusToggle(m)}
                                  className="px-2 py-1 text-[11px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                >
                                  {m.status === 'disabled' ? 'Enable' : 'Disable'}
                                </button>
                                <button
                                  onClick={() => handleDeleteMember(m)}
                                  title="Remove member"
                                  className="p-1.5 text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {m.id === currentUser.id && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold px-1.5">Current</span>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Password Update Modal */}
      {passwordMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveMemberPassword}
            className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Set Member Password</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {passwordMember.name} · {passwordMember.email}
              </p>
            </div>
            <div className="space-y-2">
              <div className="relative">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="New password (min 6 characters)"
                  value={newMemberPassword}
                  onChange={(e) => setNewMemberPassword(e.target.value)}
                  className="w-full pl-3 pr-10 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((s) => !s)}
                  aria-label={showResetPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                >
                  {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setNewMemberPassword(generateStrongPassword());
                  setShowResetPassword(true);
                }}
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                <Wand2 className="w-3 h-3" />
                <span>Generate strong password</span>
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPasswordMember(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Save Password
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Team Member Modal */}
      {editingMember && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEditMember}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Edit Team Member Account</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Update profile photo, details, role assignment, account status, and granular permissions.
              </p>
            </div>
            <AvatarPickerControl
              name={editName || editingMember.name}
              value={editAvatarUrl}
              onChange={setEditAvatarUrl}
              onError={(msg) => setFeedback(msg ? { type: 'error', message: msg } : null)}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Work Email</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Role</label>
                <select
                  value={editRole}
                  onChange={(e) => {
                    const next = e.target.value as TeamRole;
                    setEditRole(next);
                    setEditPermissions({ ...ROLE_PRESETS[next] });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {assignableRoles.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Status</label>
                <select
                  value={editStatus}
                  disabled={editingMember.id === currentUser.id}
                  onChange={(e) => setEditStatus(e.target.value as 'active' | 'invited' | 'disabled')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                >
                  <option value="active">Active</option>
                  <option value="invited">Invited</option>
                  <option value="disabled">Disabled</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                System Permissions
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                {PERM_LABELS.map((p) => (
                  <label key={p.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editPermissions[p.key]}
                      onChange={() =>
                        setEditPermissions((prev) => ({
                          ...prev,
                          [p.key]: !prev[p.key],
                        }))
                      }
                      className="rounded text-emerald-700"
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Team Member Account Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateAccount}
            className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Create Team Member Account</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Create a workspace login account so another team member can sign in and help manage the system.
              </p>
            </div>

            <AvatarPickerControl
              name={createName || 'New Member'}
              value={createAvatarUrl}
              onChange={setCreateAvatarUrl}
              onError={(msg) => setFeedback(msg ? { type: 'error', message: msg } : null)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Sarah Khan"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Work Email</label>
                <input
                  type="email"
                  required
                  placeholder="sarah@company.com"
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Assigned Role</label>
              <select
                value={createRole}
                onChange={(e) => handleCreateRoleSelect(e.target.value as TeamRole)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {assignableRoles.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{ROLE_DESCRIPTIONS[createRole]}</p>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Initial Password (required)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setCreatePassword(generateStrongPassword());
                    setShowCreatePassword(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Generate password</span>
                </button>
              </div>
              <div className="relative">
                <input
                  type={showCreatePassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  placeholder="Minimum 6 characters"
                  value={createPassword}
                  onChange={(e) => setCreatePassword(e.target.value)}
                  className="w-full pl-3 pr-10 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  type="button"
                  onClick={() => setShowCreatePassword((s) => !s)}
                  aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
                >
                  {showCreatePassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                Granted System Permissions
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
                {PERM_LABELS.map((p) => (
                  <label key={p.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createPermissions[p.key]}
                      onChange={() =>
                        setCreatePermissions((prev) => ({
                          ...prev,
                          [p.key]: !prev[p.key],
                        }))
                      }
                      className="rounded text-emerald-700"
                    />
                    <span>{p.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingAccount}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white"
              >
                {creatingAccount ? 'Creating Account...' : 'Create Account'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
