let authToken: string | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

function humaniseErrorMessage(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { code?: number; message?: string; status?: string } | string;
        message?: string;
      };
      if (parsed.error && typeof parsed.error === 'object' && typeof parsed.error.message === 'string') {
        if (parsed.error.code === 503 || parsed.error.status === 'UNAVAILABLE') {
          return 'The AI model is temporarily experiencing high demand. Please try again in a few moments.';
        }
        return parsed.error.message;
      }
      if (typeof parsed.error === 'string') return parsed.error;
      if (typeof parsed.message === 'string') return parsed.message;
    } catch {
      // Keep original message if not valid JSON
    }
  }
  return raw;
}

export async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const rawMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(humaniseErrorMessage(rawMsg));
  }

  return data as T;
}

export function formatBritishDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatBritishDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `${diffHrs}h ago`;
  const diffDays = Math.floor(diffHrs / 24);
  return `${diffDays}d ago`;
}

export function toLocalDateKey(input: string | Date | null | undefined): string {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export const POST_CATEGORIES = [
  'Business introduction posts',
  'Services promotion',
  'Local community updates',
  'Helpful tips and recommendations',
  'Before-and-after project showcases',
  'Customer success stories',
  'Seasonal promotional posts',
  'Frequently asked questions',
  'Educational posts',
  'Local service announcements',
  'Special offers',
  'Community discussion posts',
] as const;

export const CONTENT_TONES = [
  'Professional',
  'Friendly',
  'Conversational',
  'Informative',
  'Promotional',
  'Community-focused',
] as const;

export const COMMENT_CATEGORIES = [
  'Service recommendations',
  'Responses to service requests',
  'Helpful community advice',
  'Answers to questions',
  'Responses to recommendations requests',
  'Professional business introductions',
  'Responses to customer enquiries',
  'Follow-up comments',
] as const;

export const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Interested',
  'Quotation Requested',
  'Quotation Sent',
  'Converted',
  'Lost',
] as const;

export const TEAM_ROLES = [
  'Super Administrator',
  'Marketing Manager',
  'Content Creator',
  'Community Manager',
  'Sales Team',
  'Viewer',
] as const;

export const SURREY_OAK_PROFILE_ID = 'bp-surrey-oak';

export const SURREY_OAK_SERVICE_CATEGORIES = [
  'Garden Design',
  'Landscaping',
  'Planting',
  'Outdoor Living',
  'Garden Features',
  'Garden Maintenance',
] as const;

export const SURREY_OAK_VARIATION_TYPES = [
  'Educational',
  'Inspirational',
  'Service-focused',
  'Project showcase',
  'Seasonal gardening',
  'Customer problem-solving',
  'Professional advice',
  'Consultation-focused',
] as const;

export const SURREY_OAK_IMAGE_CATEGORIES = [
  'Garden transformations',
  'Porcelain patios',
  'Natural stone patios',
  'Block-paved driveways',
  'Garden design',
  'Planting schemes',
  'Specimen trees',
  'Garden rooms',
  'Pergolas',
  'Swimming pools',
  'Outdoor kitchens',
  'Garden lighting',
  'Garden maintenance',
] as const;

export const DEFAULT_SURREY_LOCATIONS = [
  'Camberley',
  'Guildford',
  'Woking',
  'Weybridge',
  'Esher',
  'Cobham',
  'Leatherhead',
  'Epsom',
  'Reigate',
  'Redhill',
  'Farnham',
  'Godalming',
  'Virginia Water',
  'Chertsey',
  'Walton-on-Thames',
  'Kingston upon Thames',
  'Haslemere',
] as const;

export function formatPostStatusLabel(status: string): string {
  switch (status) {
    case 'ai_generated':
      return 'AI Generated';
    case 'draft':
      return 'Draft';
    case 'awaiting_approval':
      return 'Awaiting Approval';
    case 'approved':
      return 'Approved';
    case 'scheduled':
      return 'Scheduled';
    case 'publishing':
      return 'Publishing';
    case 'published':
    case 'manually_published':
      return 'Published Successfully';
    case 'failed':
      return 'Publishing Failed';
    case 'cancelled':
      return 'Cancelled';
    default:
      return status.replace(/_/g, ' ');
  }
}
