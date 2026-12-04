import React from 'react';
import type { NextdoorAccount } from '../types';

export type AccountHealthTone = 'green' | 'amber' | 'red';

export interface AccountStatusMeta {
  tone: AccountHealthTone;
  label: string;
  shortLabel: string;
  dotClass: string;
  textClass: string;
  cardBorderClass: string;
  isHealthy: boolean;
}

export function getAccountStatusMeta(
  account: Pick<NextdoorAccount, 'status' | 'connectionType'>
): AccountStatusMeta {
  switch (account.status) {
    case 'connected':
      return {
        tone: 'green',
        label: 'Active · Partner API',
        shortLabel: 'Active',
        dotClass: 'bg-emerald-600 dark:bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        cardBorderClass: 'border-slate-200 dark:border-slate-800',
        isHealthy: true,
      };
    case 'assisted_mode':
      return {
        tone: 'green',
        label: 'Active · Assisted Page',
        shortLabel: 'Active',
        dotClass: 'bg-emerald-600 dark:bg-emerald-500',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        cardBorderClass: 'border-slate-200 dark:border-slate-800',
        isHealthy: true,
      };
    case 'needs_reauth':
      return {
        tone: 'amber',
        label: 'Needs Re-authentication',
        shortLabel: 'Needs Re-auth',
        dotClass: 'bg-amber-500 dark:bg-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400',
        cardBorderClass: 'border-amber-300 dark:border-amber-800/80',
        isHealthy: false,
      };
    case 'paused':
      return {
        tone: 'amber',
        label: 'Paused',
        shortLabel: 'Paused',
        dotClass: 'bg-amber-500 dark:bg-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400',
        cardBorderClass: 'border-slate-200 dark:border-slate-800',
        isHealthy: false,
      };
    case 'connection_failed':
      return {
        tone: 'red',
        label: 'Connection Failed',
        shortLabel: 'Connection Failed',
        dotClass: 'bg-red-600 dark:bg-red-500',
        textClass: 'text-red-700 dark:text-red-400',
        cardBorderClass: 'border-red-300 dark:border-red-900/80',
        isHealthy: false,
      };
    default:
      return {
        tone: 'amber',
        label: 'Needs Attention',
        shortLabel: 'Attention',
        dotClass: 'bg-amber-500 dark:bg-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400',
        cardBorderClass: 'border-slate-200 dark:border-slate-800',
        isHealthy: false,
      };
  }
}

interface AccountStatusIndicatorProps {
  account: Pick<NextdoorAccount, 'status' | 'connectionType' | 'healthMessage'>;
  compact?: boolean;
  className?: string;
}

export function AccountStatusIndicator({
  account,
  compact = false,
  className = '',
}: AccountStatusIndicatorProps) {
  const meta = getAccountStatusMeta(account);
  return (
    <span
      title={account.healthMessage || meta.label}
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`w-2 h-2 rounded-full shrink-0 ${meta.dotClass}`}
      />
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}
