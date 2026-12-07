import React from 'react';
import { ArrowUpRight } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { DashboardSummary, LeadItem, PostItem } from '../types';

interface PerformanceOverviewProps {
  summary: DashboardSummary | null;
  posts?: PostItem[];
  leads?: LeadItem[];
  onNavigate?: (section: string) => void;
  analyticsTarget?: string;
}

interface ChartMetricRow {
  metric: string;
  value: number;
  detail: string;
  color: string;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartMetricRow }>;
}

function PerformanceChartTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 shadow-sm text-xs">
      <div className="font-semibold text-slate-900 dark:text-white">{item.metric}</div>
      <div className="font-mono tabular-nums text-sm font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
        {item.value.toFixed(1)}%
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.detail}</div>
    </div>
  );
}

export function PerformanceOverview({
  summary,
  posts = [],
  leads = [],
  onNavigate,
  analyticsTarget = 'surrey-analytics',
}: PerformanceOverviewProps) {
  const publishedPosts = posts.filter(
    (p) => p.status === 'published' || p.status === 'manually_published'
  );
  const totalViews = publishedPosts.reduce((acc, p) => acc + p.viewsCount, 0);
  const totalInteractions = publishedPosts.reduce(
    (acc, p) =>
      acc +
      p.likesCount +
      p.recommendationsCount +
      p.commentsCount +
      p.sharesCount +
      p.websiteClicksCount,
    0
  );

  const engagementRate = summary
    ? summary.stats.communityEngagementRate
    : totalViews > 0
      ? Number(((totalInteractions / totalViews) * 100).toFixed(1))
      : 0;

  const convertedLeads = leads.filter((l) => l.status === 'Converted').length;
  const qualifiedLeads = leads.filter(
    (l) =>
      l.status === 'Interested' ||
      l.status === 'Quotation Requested' ||
      l.status === 'Quotation Sent' ||
      l.status === 'Converted'
  ).length;

  const leadConversionRate =
    leads.length > 0 ? Number(((convertedLeads / leads.length) * 100).toFixed(1)) : 0;
  const qualifiedPipelineRate =
    leads.length > 0 ? Number(((qualifiedLeads / leads.length) * 100).toFixed(1)) : 0;

  const automationSuccessRate = summary ? summary.stats.automationSuccessRate : 0;
  const publishedCount = summary ? summary.stats.totalPostsPublished : publishedPosts.length;
  const repliesReceived = summary ? summary.stats.repliesReceived : 0;

  const chartData: ChartMetricRow[] = [
    {
      metric: 'Engagement Rate',
      value: Math.min(100, Math.max(0, engagementRate)),
      detail:
        totalViews > 0
          ? `${totalInteractions} interactions across ${totalViews} views`
          : `${publishedCount} published posts tracked`,
      color: '#14532d',
    },
    {
      metric: 'Lead Conversion',
      value: Math.min(100, Math.max(0, leadConversionRate)),
      detail: `${convertedLeads} of ${leads.length} Surrey leads converted`,
      color: '#b45309',
    },
    {
      metric: 'Qualified Leads',
      value: Math.min(100, Math.max(0, qualifiedPipelineRate)),
      detail: `${qualifiedLeads} of ${leads.length} interested, quoted, or converted`,
      color: '#0f766e',
    },
    {
      metric: 'Automation Health',
      value: Math.min(100, Math.max(0, automationSuccessRate)),
      detail: `${repliesReceived} neighbour replies · ${publishedCount} published`,
      color: '#475569',
    },
  ];

  const hasActivity = publishedCount > 0 || leads.length > 0 || totalViews > 0;

  return (
    <section
      aria-label="Performance Overview"
      className="bg-white dark:bg-[#111916] border border-stone-200/90 dark:border-slate-800 rounded-xl p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Performance Overview
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Key Nextdoor engagement, lead conversion, and automation health metrics for Surrey OAK Landscapes
          </p>
        </div>

        {onNavigate && (
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white whitespace-nowrap surface-transition"
            >
              <span>Lead Pipeline</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate(analyticsTarget)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#144530] dark:text-emerald-400 hover:underline whitespace-nowrap"
            >
              <span>Full Analytics</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Single-elevation hairline KPI summary strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-stone-100 dark:divide-slate-800 border-y border-stone-100 dark:border-slate-800 py-4 my-5">
        <div className="pb-3 sm:pb-0 sm:pr-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Engagement Rate
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-[#14532d] dark:text-emerald-400 mt-1">
            {engagementRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {totalViews > 0
              ? `${totalInteractions} interactions · ${totalViews} views`
              : `${publishedCount} published posts`}
          </div>
        </div>

        <div className="py-3 sm:py-0 sm:px-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Lead Conversion
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {leadConversionRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {convertedLeads} of {leads.length} leads converted
          </div>
        </div>

        <div className="py-3 sm:py-0 sm:px-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Qualified Pipeline
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400 mt-1">
            {qualifiedPipelineRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {qualifiedLeads} interested or quoted
          </div>
        </div>

        <div className="pt-3 sm:pt-0 sm:pl-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Automation Health
          </div>
          <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {automationSuccessRate.toFixed(1)}%
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {repliesReceived} replies · {publishedCount} published
          </div>
        </div>
      </div>

      {/* Simple Recharts Bar Chart */}
      <div className="h-56 w-full min-w-0">
        <ResponsiveContainer width="100%" height={224}>
          <BarChart
            data={chartData}
            margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
          >
            <CartesianGrid
              strokeDasharray="3 3"
              vertical={false}
              stroke="rgba(148, 163, 184, 0.22)"
            />
            <XAxis
              dataKey="metric"
              tick={{ fontSize: 12, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              domain={[0, 100]}
              unit="%"
              tick={{ fontSize: 11, fill: '#64748b' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<PerformanceChartTooltip />}
              cursor={{ fill: 'rgba(148, 163, 184, 0.1)' }}
            />
            <Bar dataKey="value" radius={[6, 6, 0, 0]} maxBarSize={54}>
              {chartData.map((entry) => (
                <Cell key={entry.metric} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      {!hasActivity && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3">
          No published post views or tracked leads recorded yet — rates will populate automatically from live Nextdoor activity and CRM status updates.
        </p>
      )}
    </section>
  );
}
