import React, { useState } from 'react';
import { Calendar as CalendarIcon, PauseCircle, PlayCircle, Clock, Trash2, Edit3, RotateCcw, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { apiFetch, formatBritishDateTime, formatPostStatusLabel, toLocalDateKey, toLocalDatetimeInput } from '../lib/api';
import type {
  AutomationGlobalSettings,
  CommentQueueItem,
  PostItem,
  TeamMember,
} from '../types';

interface CalendarViewProps {
  posts: PostItem[];
  comments: CommentQueueItem[];
  globalSettings: AutomationGlobalSettings | null;
  currentUser: TeamMember;
  onRefresh: () => Promise<void>;
}

interface CalendarEntry {
  id: string;
  kind: 'post' | 'comment';
  title: string;
  subtitle: string;
  status: string;
  timestamp: string;
  rawPost?: PostItem;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CalendarView({
  posts,
  comments,
  globalSettings,
  currentUser,
  onRefresh,
}: CalendarViewProps) {
  const [viewMode, setViewMode] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateKey(new Date()));
  const [reschedulePost, setReschedulePost] = useState<PostItem | null>(null);
  const [newScheduleTime, setNewScheduleTime] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const entries: CalendarEntry[] = [
    ...posts
      .filter((p) => p.scheduledFor || p.publishedAt)
      .map((p) => ({
        id: p.id,
        kind: 'post' as const,
        title: p.title,
        subtitle: `${p.category} · ${p.neighbourhood}`,
        status: p.status,
        timestamp: p.scheduledFor ?? p.publishedAt ?? p.createdAt,
        rawPost: p,
      })),
    ...comments
      .filter((c) => c.scheduledFor || c.publishedAt)
      .map((c) => ({
        id: c.id,
        kind: 'comment' as const,
        title: c.discussionTitle ? `Comment: ${c.discussionTitle}` : 'Scheduled Comment',
        subtitle: `${c.category} · ${c.neighbourhood ?? 'Local'}`,
        status: c.status,
        timestamp: c.scheduledFor ?? c.publishedAt ?? c.createdAt,
      })),
  ].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

  const baseDate = new Date(`${selectedDate}T12:00:00`);

  // Compute Monday-start week days around selectedDate
  const dayOfWeek = (baseDate.getDay() + 6) % 7; // Mon=0 .. Sun=6
  const weekDays = Array.from({ length: 7 }, (_, idx) => {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - dayOfWeek + idx);
    const iso = toLocalDateKey(d);
    return {
      iso,
      label: WEEKDAYS[idx],
      dayNum: d.getDate(),
      items: entries.filter((e) => toLocalDateKey(e.timestamp) === iso),
    };
  });

  // Compute Monthly grid cells (Monday-start)
  const monthYear = baseDate.getFullYear();
  const monthIdx = baseDate.getMonth();
  const firstOfMonth = new Date(monthYear, monthIdx, 1, 12, 0, 0);
  const daysInMonth = new Date(monthYear, monthIdx + 1, 0).getDate();
  const leadingBlanks = (firstOfMonth.getDay() + 6) % 7;
  const monthCells = [
    ...Array.from({ length: leadingBlanks }, () => null),
    ...Array.from({ length: daysInMonth }, (_, idx) => {
      const dayNum = idx + 1;
      const iso = `${monthYear}-${String(monthIdx + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      return {
        iso,
        dayNum,
        items: entries.filter((e) => toLocalDateKey(e.timestamp) === iso),
      };
    }),
  ];

  const filteredEntries = entries.filter((item) => {
    const itemIso = toLocalDateKey(item.timestamp);
    if (viewMode === 'daily') {
      return itemIso === selectedDate;
    }
    if (viewMode === 'weekly') {
      return weekDays.some((w) => w.iso === itemIso);
    }
    const itemDate = new Date(item.timestamp);
    return itemDate.getMonth() === monthIdx && itemDate.getFullYear() === monthYear;
  });

  async function handleToggleGlobalPause() {
    if (!globalSettings) return;
    setFeedback(null);
    try {
      await apiFetch('/api/automations/pause-all', {
        method: 'POST',
        body: JSON.stringify({ paused: !globalSettings.globalPaused }),
      });
      await onRefresh();
      setFeedback({
        type: 'success',
        message: globalSettings.globalPaused ? 'Automation schedule resumed.' : 'All automated publishing paused.',
      });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to update pause status.' });
    }
  }

  async function handleUpdateScheduleConfig(patch: Partial<AutomationGlobalSettings>) {
    setFeedback(null);
    try {
      await apiFetch('/api/automations/settings', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Posting cadence and quiet hours updated.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to save schedule config.' });
    }
  }

  async function handleSaveReschedule(e: React.FormEvent) {
    e.preventDefault();
    if (!reschedulePost || !newScheduleTime) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/posts/${reschedulePost.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          scheduledFor: new Date(newScheduleTime).toISOString(),
          status: 'scheduled',
        }),
      });
      setReschedulePost(null);
      setNewScheduleTime('');
      await onRefresh();
      setFeedback({ type: 'success', message: 'Post rescheduled.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to reschedule post.' });
    }
  }

  async function handleDeleteDraft(id: string) {
    setFeedback(null);
    try {
      await apiFetch(`/api/posts/${id}`, { method: 'DELETE' });
      await onRefresh();
      setFeedback({ type: 'success', message: 'Post removed from calendar.' });
    } catch (err) {
      setFeedback({ type: 'error', message: err instanceof Error ? err.message : 'Unable to delete post.' });
    }
  }

  const unscheduledDrafts = posts.filter((p) => p.status === 'draft');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">AI Content Calendar</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Schedule posts and approved comments within configured daily limits and quiet hours.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['daily', 'weekly', 'monthly'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setViewMode(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  viewMode === m
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {currentUser.permissions.canManageAutomations && globalSettings && (
            <button
              onClick={handleToggleGlobalPause}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                globalSettings.globalPaused
                  ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                  : 'border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30'
              }`}
            >
              {globalSettings.globalPaused ? <PlayCircle className="w-4 h-4" /> : <PauseCircle className="w-4 h-4" />}
              <span>{globalSettings.globalPaused ? 'Resume Automation' : 'Pause Automation'}</span>
            </button>
          )}
        </div>
      </div>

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

      {/* Frequency & Quiet Hours Bar */}
      {globalSettings && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Focus Date</label>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Posting Frequency</label>
            <select
              value={globalSettings.postingFrequency}
              disabled={!currentUser.permissions.canManageAutomations}
              onChange={(e) =>
                handleUpdateScheduleConfig({
                  postingFrequency: e.target.value as AutomationGlobalSettings['postingFrequency'],
                })
              }
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="daily">Daily (Max cap enforced)</option>
              <option value="5x_week">5 Posts / Week (Mon–Fri)</option>
              <option value="3x_week">3 Posts / Week (Mon, Wed, Fri)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
              Quiet Hours ({globalSettings.timezone || 'Europe/London'})
            </label>
            <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              <span>{globalSettings.quietHoursStart} – {globalSettings.quietHoursEnd}</span>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">Daily &amp; Weekly Caps</label>
            <div className="text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
              {globalSettings.maxPostsPerDay}/day · {globalSettings.maxPostsPerWeek ?? 5}/wk · {globalSettings.maxCommentsPerDay} cmts
            </div>
          </div>
        </div>
      )}

      {/* Interactive Weekly Columns */}
      {viewMode === 'weekly' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {weekDays.map((day) => {
            const isSelected = day.iso === selectedDate;
            return (
              <button
                key={day.iso}
                type="button"
                onClick={() => setSelectedDate(day.iso)}
                className={`text-left bg-white dark:bg-slate-900 border rounded-xl p-3 space-y-2 transition-colors ${
                  isSelected ? 'border-emerald-600 dark:border-emerald-500' : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-900 dark:text-white">{day.label}</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">{day.dayNum}</span>
                </div>
                {day.items.length === 0 ? (
                  <div className="text-[11px] text-slate-400">Open slot</div>
                ) : (
                  <div className="space-y-1">
                    {day.items.slice(0, 3).map((it) => (
                      <div
                        key={`${it.kind}-${it.id}`}
                        className="text-[11px] truncate text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded"
                      >
                        {it.title}
                      </div>
                    ))}
                    {day.items.length > 3 && (
                      <div className="text-[10px] text-slate-400 font-mono">+{day.items.length - 3} more</div>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Interactive Monthly Calendar Grid */}
      {viewMode === 'monthly' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              {baseDate.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Click a day to filter its schedule</span>
          </div>
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-medium text-slate-500 dark:text-slate-400">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">{w}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {monthCells.map((cell, idx) =>
              !cell ? (
                <div key={`blank-${idx}`} className="h-16 rounded-lg bg-slate-50/40 dark:bg-slate-950/30" />
              ) : (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => {
                    setSelectedDate(cell.iso);
                    setViewMode('daily');
                  }}
                  className={`h-16 p-1.5 text-left rounded-lg border flex flex-col justify-between transition-colors ${
                    cell.iso === selectedDate
                      ? 'border-emerald-600 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {cell.dayNum}
                  </span>
                  {cell.items.length > 0 && (
                    <span className="text-[10px] font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                      {cell.items.length} item{cell.items.length > 1 ? 's' : ''}
                    </span>
                  )}
                </button>
              )
            )}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Scheduled & Published Timeline */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white capitalize">
              {viewMode} Content Schedule ({filteredEntries.length})
            </h3>
            <CalendarIcon className="w-4 h-4 text-slate-400" />
          </div>

          {filteredEntries.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No scheduled or published items in this {viewMode} window.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredEntries.map((item) => (
                <div key={`${item.kind}-${item.id}`} className="py-4 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {formatBritishDateTime(item.timestamp)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.kind}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          item.status === 'published' || item.status === 'manually_published'
                            ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                            : item.status === 'awaiting_approval'
                              ? 'text-amber-700 dark:text-amber-400 font-medium'
                              : item.status === 'failed'
                                ? 'text-red-700 dark:text-red-400 font-medium'
                                : 'text-sky-700 dark:text-sky-400 font-medium'
                        }
                      >
                        {formatPostStatusLabel(item.status)}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.title}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{item.subtitle}</div>
                  </div>

                  {item.rawPost && currentUser.permissions.canApprove && (
                    <div className="flex items-center gap-2 shrink-0">
                      {item.status === 'failed' && (
                        <button
                          onClick={async () => {
                            setFeedback(null);
                            try {
                              await apiFetch(`/api/posts/${item.rawPost!.id}/approve`, {
                                method: 'POST',
                                body: JSON.stringify({
                                  targetStatus: 'scheduled',
                                  scheduledFor: new Date(Date.now() + 900000).toISOString(),
                                }),
                              });
                              await onRefresh();
                              setFeedback({ type: 'success', message: `Re-queued "${item.title}" for retry.` });
                            } catch (err) {
                              setFeedback({
                                type: 'error',
                                message: err instanceof Error ? err.message : 'Unable to retry post.',
                              });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Retry</span>
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setReschedulePost(item.rawPost!);
                          setNewScheduleTime(toLocalDatetimeInput(item.timestamp));
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Reschedule</span>
                      </button>
                      <button
                        onClick={() => handleDeleteDraft(item.rawPost!.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600"
                        title="Delete"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Unscheduled Drafts Tray */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-1">Unscheduled Drafts ({unscheduledDrafts.length})</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">Assign a date and time to place drafts onto the calendar.</p>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {unscheduledDrafts.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">No unscheduled drafts remaining.</p>
            ) : (
              unscheduledDrafts.map((d) => (
                <div key={d.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">{d.title}</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{d.category} · {d.neighbourhood}</div>
                  <div className="flex items-center gap-2">
                    {currentUser.permissions.canApprove && (
                      <button
                        onClick={() => {
                          setReschedulePost(d);
                          setNewScheduleTime(toLocalDatetimeInput(new Date(Date.now() + 86400000).toISOString()));
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-700 text-white"
                      >
                        Schedule
                      </button>
                    )}
                    <button
                      onClick={() => handleDeleteDraft(d.id)}
                      className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      Delete Draft
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {reschedulePost && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveReschedule}
            className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Schedule / Reschedule Post</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">{reschedulePost.title}</p>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Target Date &amp; Time</label>
              <input
                type="datetime-local"
                required
                value={newScheduleTime}
                onChange={(e) => setNewScheduleTime(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReschedulePost(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white">
                Confirm Schedule
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
