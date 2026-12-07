import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2, AlertTriangle, XCircle, Clock } from 'lucide-react';
import { formatBritishDateTime } from '../lib/api';
import type { DashboardSummary, LeadItem, PostItem } from '../types';
import { InteractiveAreaChart, InteractiveDualBarChart } from './Charts';
import { PerformanceOverview } from './PerformanceOverview';

interface DashboardViewProps {
  summary: DashboardSummary | null;
  posts?: PostItem[];
  leads?: LeadItem[];
  loading: boolean;
  onNavigate: (section: string) => void;
}

export function DashboardView({ summary, posts = [], leads = [], loading, onNavigate }: DashboardViewProps) {
  const [chartMode, setChartMode] = useState<'weekly' | 'monthly'>('weekly');
  const [activityChartTab, setActivityChartTab] = useState<'posting' | 'comments' | 'leads'>('posting');

  if (loading || !summary) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {Array.from({ length: 12 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
        </div>
      </div>
    );
  }

  const { stats, dailyMetrics, categoryPerformance, recentLogs } = summary;
  const engagementSlice = chartMode === 'weekly' ? dailyMetrics.slice(-7) : dailyMetrics;

  const statItems: Array<{
    label: string;
    value: string | number;
    context: string;
    target?: string;
    highlight?: 'warning' | 'positive';
  }> = [
    { label: 'Total Posts Published', value: stats.totalPostsPublished, context: 'Across active Surrey neighbourhoods', target: 'posts' },
    { label: 'Scheduled Posts', value: stats.scheduledPosts, context: 'Queued in content calendar', target: 'calendar' },
    { label: 'Draft Posts', value: stats.draftPosts, context: 'Ready for editing', target: 'posts' },
    { label: 'Total Comments Published', value: stats.totalCommentsPublished, context: 'Helpful thread replies', target: 'comments-replies' },
    { label: 'Replies Received', value: stats.repliesReceived, context: 'From local neighbours', target: 'comments-replies' },
    { label: 'Community Engagement Rate', value: `${stats.communityEngagementRate}%`, context: '30-day rolling average', highlight: 'positive' },
    { label: 'Likes and Recommendations', value: stats.likesAndRecommendations, context: 'Neighbour endorsements' },
    { label: 'Potential Customer Leads', value: stats.potentialCustomerLeads, context: 'Active CRM pipeline', target: 'leads', highlight: 'positive' },
    { label: 'New Conversations', value: stats.newConversations, context: 'Requiring team or AI reply', target: 'comments-replies' },
    {
      label: 'Posts Requiring Approval',
      value: stats.postsRequiringApproval,
      context: 'Posts & comments in queue',
      target: 'posts',
      highlight: stats.postsRequiringApproval > 0 ? 'warning' : undefined,
    },
    { label: 'Automation Success Rate', value: `${stats.automationSuccessRate}%`, context: 'Idempotent job reliability', target: 'automation-settings' },
    {
      label: 'Last Automation Activity',
      value: formatBritishDateTime(stats.lastAutomationActivity),
      context: 'Background scheduler cycle',
      target: 'activity-logs',
    },
  ];

  const maxCategoryEng = Math.max(1, ...categoryPerformance.map((c) => c.engagement));

  return (
    <div className="space-y-8">
      {/* 12 Required Statistics Grid */}
      <section aria-label="Key Performance Metrics">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Surrey Neighbourhood Performance</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Live Surrey OAK Landscapes metrics across posts, community discussions, and local lead generation
            </p>
          </div>
          <button
            onClick={() => onNavigate('surrey-ai-generator')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Generate New Post</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {statItems.map((item) => (
            <div
              key={item.label}
              onClick={item.target ? () => onNavigate(item.target!) : undefined}
              className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 transition-colors ${
                item.target ? 'cursor-pointer hover:border-slate-300 dark:hover:border-slate-700' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">{item.label}</span>
                {item.target && <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </div>
              <div
                className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${
                  item.highlight === 'warning'
                    ? 'text-amber-600 dark:text-amber-400'
                    : item.highlight === 'positive'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-white'
                }`}
              >
                {item.value}
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{item.context}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Performance Overview Summary + Recharts Bar Chart */}
      <PerformanceOverview
        summary={summary}
        posts={posts}
        leads={leads}
        onNavigate={onNavigate}
        analyticsTarget="analytics"
      />

      {/* Primary Interactive Charts */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {chartMode === 'weekly' ? 'Weekly Engagement Growth' : 'Monthly Audience Engagement'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Community engagement rate (%) across local Nextdoor neighbourhoods
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                onClick={() => setChartMode('weekly')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'weekly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Weekly
              </button>
              <button
                onClick={() => setChartMode('monthly')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'monthly'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          <InteractiveAreaChart data={engagementSlice} valueKey="engagementRate" unit="%" strokeColor="#15803d" />
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                {activityChartTab === 'posting'
                  ? 'Daily Posting Activity'
                  : activityChartTab === 'comments'
                    ? 'Comments & Replies Performance'
                    : 'Lead Generation Performance'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Daily output and local neighbour response volume
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              <button
                onClick={() => setActivityChartTab('posting')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activityChartTab === 'posting'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Posts
              </button>
              <button
                onClick={() => setActivityChartTab('comments')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activityChartTab === 'comments'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Comments
              </button>
              <button
                onClick={() => setActivityChartTab('leads')}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  activityChartTab === 'leads'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Leads
              </button>
            </div>
          </div>

          {activityChartTab === 'posting' && (
            <InteractiveDualBarChart
              data={dailyMetrics}
              primaryKey="postsPublished"
              secondaryKey="likesAndRecs"
              primaryLabel="Posts Published"
              secondaryLabel="Likes & Recs"
              primaryColor="#15803d"
              secondaryColor="#cbd5e1"
            />
          )}
          {activityChartTab === 'comments' && (
            <InteractiveDualBarChart
              data={dailyMetrics}
              primaryKey="commentsPublished"
              secondaryKey="repliesReceived"
              primaryLabel="Comments Published"
              secondaryLabel="Replies Received"
              primaryColor="#0284c7"
              secondaryColor="#94a3b8"
            />
          )}
          {activityChartTab === 'leads' && (
            <InteractiveDualBarChart
              data={dailyMetrics}
              primaryKey="leadsGenerated"
              secondaryKey="repliesReceived"
              primaryLabel="Qualified Leads"
              secondaryLabel="Total Replies"
              primaryColor="#d97706"
              secondaryColor="#cbd5e1"
            />
          )}
        </div>
      </section>

      {/* Best Performing Content Categories + Live Activity Feed */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="mb-4">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Best-Performing Content Categories</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">Weighted by neighbour likes, recommendations, and discussion replies</p>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {categoryPerformance.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                No Surrey OAK category activity recorded yet. Generate or publish a post to track category performance.
              </p>
            ) : (
              categoryPerformance.slice(0, 6).map((cat) => {
                const pct = Math.max(8, Math.round((cat.engagement / maxCategoryEng) * 100));
                return (
                  <div key={cat.category} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate pr-3">{cat.category}</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                        {cat.posts} posts · {cat.engagement} pts
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-700 dark:bg-emerald-500 rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Live Automation Activity Feed</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Recent AI generation, scheduling, monitoring, and publishing actions</p>
            </div>
            <button
              onClick={() => onNavigate('activity-logs')}
              className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0"
            >
              View full audit log
            </button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentLogs.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                No automation activity logged yet. Actions such as website syncs, AI generations, and Nextdoor publishing appear here in real time.
              </p>
            ) : (
              recentLogs.slice(0, 7).map((log) => (
                <div key={log.id} className="py-3 first:pt-0 last:pb-0 flex items-start gap-3">
                  <div className="mt-0.5 shrink-0">
                    {log.status === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                    {log.status === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
                    {log.status === 'error' && <XCircle className="w-4 h-4 text-red-600 dark:text-red-400" />}
                    {log.status === 'skipped' && <Clock className="w-4 h-4 text-slate-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{log.action}</span>
                      <span className="text-xs font-mono tabular-nums text-slate-400 dark:text-slate-500">
                        {formatBritishDateTime(log.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">{log.details}</p>
                    <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
                      {log.moduleKey.replace(/_/g, ' ')} · {log.actor}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
