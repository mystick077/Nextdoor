import React, { useState } from 'react';
import type { DailyMetricPoint } from '../types';

interface DualBarChartProps {
  data: DailyMetricPoint[];
  primaryKey: keyof DailyMetricPoint;
  secondaryKey: keyof DailyMetricPoint;
  primaryLabel: string;
  secondaryLabel: string;
  primaryColor?: string;
  secondaryColor?: string;
}

export function InteractiveDualBarChart({
  data,
  primaryKey,
  secondaryKey,
  primaryLabel,
  secondaryLabel,
  primaryColor = '#15803d',
  secondaryColor = '#94a3b8',
}: DualBarChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const slice = data.slice(-14);
  if (slice.length === 0) {
    return (
      <div className="h-52 rounded-lg border border-dashed border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/30 flex items-center justify-center px-6 text-center text-xs text-slate-500 dark:text-slate-400">
        No activity data recorded yet — publish a Surrey OAK post or sync engagement to populate trends.
      </div>
    );
  }
  const maxVal = Math.max(
    1,
    ...slice.map((d) => Math.max(Number(d[primaryKey]), Number(d[secondaryKey])))
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: primaryColor }} />
            {primaryLabel}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: secondaryColor }} />
            {secondaryLabel}
          </span>
        </div>
        {hoverIdx !== null && slice[hoverIdx] ? (
          <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
            {slice[hoverIdx].date.slice(5)} · {String(slice[hoverIdx][primaryKey])} / {String(slice[hoverIdx][secondaryKey])}
          </span>
        ) : (
          <span>Last 14 days</span>
        )}
      </div>

      <div className="h-44 flex items-end gap-1.5 pt-4 border-b border-slate-200 dark:border-slate-800 pb-2">
        {slice.map((item, idx) => {
          const v1 = Number(item[primaryKey]);
          const v2 = Number(item[secondaryKey]);
          const h1 = Math.max(4, Math.round((v1 / maxVal) * 100));
          const h2 = Math.max(4, Math.round((v2 / maxVal) * 100));
          const isActive = hoverIdx === idx;

          return (
            <div
              key={item.date}
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              className={`flex-1 flex flex-col items-center justify-end h-full rounded-sm transition-colors ${
                isActive ? 'bg-slate-100/80 dark:bg-slate-800/60' : ''
              }`}
            >
              <div className="w-full flex items-end justify-center gap-0.5 h-full px-0.5">
                <div
                  className="w-1/2 rounded-t-xs transition-all duration-150"
                  style={{ height: `${h1}%`, backgroundColor: primaryColor }}
                  title={`${item.date}: ${primaryLabel} ${v1}`}
                />
                <div
                  className="w-1/2 rounded-t-xs transition-all duration-150"
                  style={{ height: `${h2}%`, backgroundColor: secondaryColor }}
                  title={`${item.date}: ${secondaryLabel} ${v2}`}
                />
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
        <span>{slice[0]?.date.slice(5) ?? ''}</span>
        <span>{slice[Math.floor(slice.length / 2)]?.date.slice(5) ?? ''}</span>
        <span>{slice[slice.length - 1]?.date.slice(5) ?? ''}</span>
      </div>
    </div>
  );
}

interface AreaLineChartProps {
  data: DailyMetricPoint[];
  valueKey: keyof DailyMetricPoint;
  unit?: string;
  strokeColor?: string;
}

export function InteractiveAreaChart({
  data,
  valueKey,
  unit = '',
  strokeColor = '#15803d',
}: AreaLineChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (data.length === 0) {
    return (
      <div className="h-52 rounded-lg border border-dashed border-stone-200 dark:border-slate-800 bg-stone-50/50 dark:bg-slate-950/30 flex items-center justify-center px-6 text-center text-xs text-slate-500 dark:text-slate-400">
        No engagement readings yet — metrics update automatically as Surrey OAK posts and replies are recorded.
      </div>
    );
  }

  const width = 520;
  const height = 165;
  const padX = 8;
  const padY = 14;
  const values = data.map((d) => Number(d[valueKey]));
  const minVal = Math.min(...values);
  const maxVal = Math.max(minVal + 1, ...values);

  const coords = data.map((d, i) => {
    const x =
      data.length === 1
        ? width / 2
        : padX + (i / (data.length - 1)) * (width - padX * 2);
    const norm = (Number(d[valueKey]) - minVal) / (maxVal - minVal);
    const y = height - padY - norm * (height - padY * 2);
    return { x, y, point: d };
  });

  const linePath = coords.map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;
  const active = hoverIdx !== null ? coords[hoverIdx] : coords[coords.length - 1];

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-500 dark:text-slate-400">
          {hoverIdx !== null ? `${active.point.date}` : 'Latest reading'}
        </span>
        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {String(active.point[valueKey])}{unit}
        </span>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id={`grad-${String(valueKey)}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75].map((ratio) => {
          const y = padY + ratio * (height - padY * 2);
          return (
            <line
              key={ratio}
              x1={padX}
              x2={width - padX}
              y1={y}
              y2={y}
              stroke="currentColor"
              className="text-slate-200 dark:text-slate-800"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
          );
        })}

        <path d={areaPath} fill={`url(#grad-${String(valueKey)})`} />
        <path d={linePath} fill="none" stroke={strokeColor} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />

        {coords.map((c, i) => (
          <g key={c.point.date} onMouseEnter={() => setHoverIdx(i)} onMouseLeave={() => setHoverIdx(null)}>
            <rect
              x={c.x - width / coords.length / 2}
              y={0}
              width={width / coords.length}
              height={height}
              fill="transparent"
              className="cursor-crosshair"
            />
            {hoverIdx === i && (
              <>
                <line x1={c.x} x2={c.x} y1={padY} y2={height} stroke={strokeColor} strokeOpacity="0.35" strokeWidth="1" />
                <circle cx={c.x} cy={c.y} r="4" fill={strokeColor} stroke="#ffffff" strokeWidth="1.5" />
              </>
            )}
          </g>
        ))}
      </svg>

      <div className="flex justify-between text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
        <span>{data[0]?.date.slice(5)}</span>
        <span>{data.length > 2 ? data[Math.floor(data.length / 2)]?.date.slice(5) : ''}</span>
        <span>{data.length > 1 ? data[data.length - 1]?.date.slice(5) : ''}</span>
      </div>
    </div>
  );
}
