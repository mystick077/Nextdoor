import React, { useState } from 'react';
import {
  OctagonPause,
  Play,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Settings2,
  ScrollText,
} from 'lucide-react';
import { apiFetch, formatBritishDateTime } from '../lib/api';
import type {
  AutomationGlobalSettings,
  AutomationLogItem,
  AutomationModule,
  TeamMember,
} from '../types';

interface AutomationSettingsViewProps {
  modules: AutomationModule[];
  globalSettings: AutomationGlobalSettings | null;
  logs: AutomationLogItem[];
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

export function AutomationSettingsView({
  modules,
  globalSettings,
  logs,
  currentUser,
  onRefresh,
}: AutomationSettingsViewProps) {
  const [runningCycle, setRunningCycle] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [configuringMod, setConfiguringMod] = useState<AutomationModule | null>(null);
  const [draftConfig, setDraftConfig] = useState<Record<string, string | number | boolean>>({});
  const [viewingLogsMod, setViewingLogsMod] = useState<AutomationModule | null>(null);

  if (!globalSettings) return null;

  async function handlePauseAll() {
    setFeedback(null);
    try {
      await apiFetch('/api/automations/pause-all', {
        method: 'POST',
        body: JSON.stringify({ paused: !globalSettings!.globalPaused }),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: globalSettings!.globalPaused ? 'All automation modules resumed.' : 'PAUSE ALL AUTOMATIONS activated.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update pause state.' });
    }
  }

  async function handleRunCycle() {
    setRunningCycle(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ skippedReason: string | null; postsProcessed: number; commentsProcessed: number }>(
        '/api/automations/run-cycle',
        { method: 'POST' }
      );
      await onRefresh();
      setFeedback({
        type: 'success',
        message: res.skippedReason
          ? `Scheduler skipped: ${res.skippedReason}`
          : `Scheduler cycle finished: ${res.postsProcessed} post(s) and ${res.commentsProcessed} comment(s) processed.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Scheduler run failed.' });
    } finally {
      setRunningCycle(false);
    }
  }

  async function handleToggleModule(mod: AutomationModule) {
    setFeedback(null);
    try {
      await apiFetch(`/api/automations/modules/${mod.key}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled: !mod.enabled }),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: `${mod.name} ${mod.enabled ? 'disabled' : 'enabled'}.`,
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to toggle module.' });
    }
  }

  async function handleSaveModuleConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configuringMod) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/automations/modules/${configuringMod.key}`, {
        method: 'PUT',
        body: JSON.stringify({ config: draftConfig }),
      });
      const modName = configuringMod.name;
      setConfiguringMod(null);
      await onRefresh();
      setFeedback({ type: 'success', message: `Saved configuration for ${modName}.` });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save module configuration.' });
    }
  }

  async function handleUpdateGlobal(patch: Partial<AutomationGlobalSettings>) {
    setFeedback(null);
    try {
      await apiFetch('/api/automations/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Global automation guardrails saved.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save global settings.' });
    }
  }

  const canManage = currentUser.permissions.canManageAutomations;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Automation Control Centre</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure all 10 autonomous modules, module parameters, daily safety limits, quiet hours, and idempotent retry policies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canManage && (
            <>
              <button
                onClick={handleRunCycle}
                disabled={runningCycle}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${runningCycle ? 'animate-spin' : ''}`} />
                <span>{runningCycle ? 'Running...' : 'Run Scheduler Now'}</span>
              </button>

              <button
                onClick={handlePauseAll}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                  globalSettings.globalPaused
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                    : 'bg-red-600 hover:bg-red-700 text-white'
                }`}
              >
                {globalSettings.globalPaused ? <Play className="w-3.5 h-3.5" /> : <OctagonPause className="w-3.5 h-3.5" />}
                <span>{globalSettings.globalPaused ? 'RESUME ALL AUTOMATIONS' : 'PAUSE ALL AUTOMATIONS'}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {globalSettings.globalPaused && (
        <div className="flex items-center gap-2 px-4 py-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>Global Emergency Pause is active. No scheduled posts, comments, or automated replies will dispatch until resumed.</span>
        </div>
      )}

      {feedback && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs ${
            feedback.type === 'success'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Global Guardrails */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Global Publishing Mode, Safety Limits &amp; Quiet Hours ({globalSettings.timezone || 'Europe/London'})
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Publishing Mode</label>
            <select
              disabled={!canManage}
              value={globalSettings.publishingMode ?? 'approval'}
              onChange={(e) =>
                handleUpdateGlobal({
                  publishingMode: e.target.value as AutomationGlobalSettings['publishingMode'],
                  requireApprovalForPosts: e.target.value !== 'automatic',
                })
              }
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="manual">Manual Mode (Drafts Only)</option>
              <option value="approval">Approval Mode (Human Review)</option>
              <option value="automatic">Automatic Mode (Partner API Dispatch)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Timezone</label>
            <select
              disabled={!canManage}
              value={globalSettings.timezone || 'Europe/London'}
              onChange={(e) => handleUpdateGlobal({ timezone: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            >
              <option value="Europe/London">Europe/London (UK)</option>
              <option value="UTC">UTC</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Quiet Hours Start</label>
            <input
              type="time"
              disabled={!canManage}
              value={globalSettings.quietHoursStart}
              onChange={(e) => handleUpdateGlobal({ quietHoursStart: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Quiet Hours End</label>
            <input
              type="time"
              disabled={!canManage}
              value={globalSettings.quietHoursEnd}
              onChange={(e) => handleUpdateGlobal({ quietHoursEnd: e.target.value })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Max Posts / Day</label>
            <input
              type="number"
              min={1}
              max={10}
              disabled={!canManage}
              value={globalSettings.maxPostsPerDay}
              onChange={(e) => handleUpdateGlobal({ maxPostsPerDay: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Max Posts / Week</label>
            <input
              type="number"
              min={1}
              max={25}
              disabled={!canManage}
              value={globalSettings.maxPostsPerWeek ?? 5}
              onChange={(e) => handleUpdateGlobal({ maxPostsPerWeek: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Max Promotional / Day</label>
            <input
              type="number"
              min={0}
              max={5}
              disabled={!canManage}
              value={globalSettings.maxPromoPostsPerDay ?? 1}
              onChange={(e) => handleUpdateGlobal({ maxPromoPostsPerDay: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Idempotent Retry Limit</label>
            <input
              type="number"
              min={1}
              max={5}
              disabled={!canManage}
              value={globalSettings.autoRetryLimit}
              onChange={(e) => handleUpdateGlobal({ autoRetryLimit: Number(e.target.value) })}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
        </div>
      </div>

      {/* All 10 Automation Modules */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {modules.map((mod) => (
          <div
            key={mod.id}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-xs mb-1">
                  <span
                    className={
                      mod.enabled && !globalSettings.globalPaused
                        ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                        : 'text-slate-500 dark:text-slate-400 font-medium'
                    }
                  >
                    {globalSettings.globalPaused ? 'Paused (Global)' : mod.enabled ? 'Active' : 'Disabled'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-400">Errors: {mod.errorCount}</span>
                </div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{mod.name}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">{mod.description}</p>
              </div>

              <button
                type="button"
                disabled={!canManage}
                onClick={() => handleToggleModule(mod)}
                aria-label={`Toggle ${mod.name}`}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                  mod.enabled ? 'bg-emerald-700' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${
                    mod.enabled ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
              <div className="min-w-0 flex-1">
                <div className="truncate">{mod.lastResult}</div>
                <div className="font-mono tabular-nums text-[10px] text-slate-400">
                  {formatBritishDateTime(mod.lastExecutedAt)}
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setViewingLogsMod(mod)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ScrollText className="w-3 h-3" />
                  <span>Logs</span>
                </button>
                {canManage && Object.keys(mod.config).length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfiguringMod(mod);
                      setDraftConfig({ ...mod.config });
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Settings2 className="w-3 h-3" />
                    <span>Configure</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Module Configuration Modal */}
      {configuringMod && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveModuleConfig}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Configure {configuringMod.name}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{configuringMod.description}</p>
            </div>
            <div className="space-y-3">
              {Object.entries(draftConfig).map(([k, val]) => (
                <div key={k}>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1 capitalize">
                    {k.replace(/([A-Z])/g, ' $1').trim()}
                  </label>
                  {typeof val === 'boolean' ? (
                    <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={val}
                        onChange={(e) => setDraftConfig({ ...draftConfig, [k]: e.target.checked })}
                        className="rounded text-emerald-700"
                      />
                      <span>{val ? 'Enabled' : 'Disabled'}</span>
                    </label>
                  ) : typeof val === 'number' ? (
                    <input
                      type="number"
                      value={val}
                      onChange={(e) => setDraftConfig({ ...draftConfig, [k]: Number(e.target.value) })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                  ) : (
                    <input
                      type="text"
                      value={String(val)}
                      onChange={(e) => setDraftConfig({ ...draftConfig, [k]: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfiguringMod(null)}
                className="px-4 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Save Module Config
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Module Execution Logs Modal */}
      {viewingLogsMod && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="w-full max-w-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">{viewingLogsMod.name} — Logs</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recent execution history and error diagnostics
                </p>
              </div>
              <button
                onClick={() => setViewingLogsMod(null)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Close
              </button>
            </div>

            <div className="overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 flex-1">
              {logs.filter((l) => l.moduleKey === viewingLogsMod.key).length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No log events recorded specifically for this module yet. Last result: {viewingLogsMod.lastResult}
                </div>
              ) : (
                logs
                  .filter((l) => l.moduleKey === viewingLogsMod.key)
                  .map((l) => (
                    <div key={l.id} className="py-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-white">{l.action}</span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {formatBritishDateTime(l.createdAt)}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">{l.details}</div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
