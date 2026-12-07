import React, { useEffect, useState } from 'react';
import { Trash2, Upload } from 'lucide-react';

interface MemberAvatarProps {
  name: string;
  avatarUrl?: string;
  sizeClass?: string;
  textClass?: string;
}

export function getMemberInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function MemberAvatar({
  name,
  avatarUrl,
  sizeClass = 'w-8 h-8',
  textClass = 'text-xs',
}: MemberAvatarProps) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const cleanUrl = (avatarUrl ?? '').trim();
  if (cleanUrl && !imgError) {
    return (
      <img
        src={cleanUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={`${sizeClass} rounded-full bg-emerald-800 dark:bg-emerald-900 text-white font-semibold flex items-center justify-center border border-emerald-700/80 shrink-0 select-none ${textClass}`}
    >
      {getMemberInitials(name)}
    </div>
  );
}

const ALLOWED_AVATAR_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export async function readAvatarFileAsDataUrl(file: File): Promise<string> {
  if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
    throw new Error('Please choose a PNG, JPEG, or WEBP image file.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Image file must be smaller than 8 MB.');
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read the selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Could not read the selected image file.'));
    reader.readAsDataURL(file);
  });

  // Downscale large portraits to 384px max dimension for crisp, lightweight storage
  const resized = await new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 384;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      if (scale >= 1 && rawDataUrl.length <= 2_000_000) {
        resolve(rawDataUrl);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawDataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const compressed = canvas.toDataURL(outputMime, 0.88);
      if (compressed.length <= 2_800_000) {
        resolve(compressed);
      } else {
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      }
    };
    img.onerror = () => resolve(rawDataUrl);
    img.src = rawDataUrl;
  });

  if (resized.length > 2_800_000) {
    throw new Error('Processed image is still too large. Please pick a smaller photo.');
  }
  return resized;
}

interface AvatarPickerControlProps {
  name: string;
  value: string;
  onChange: (nextUrl: string) => void;
  onError?: (message: string | null) => void;
  label?: string;
}

export function AvatarPickerControl({
  name,
  value,
  onChange,
  onError,
  label = 'Profile Photo (optional)',
}: AvatarPickerControlProps) {
  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      onError?.(null);
      const dataUrl = await readAvatarFileAsDataUrl(file);
      onChange(dataUrl);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Unable to process selected image.');
    }
  }

  return (
    <div className="space-y-2.5">
      <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">{label}</label>
      <div className="flex items-center gap-3.5">
        <MemberAvatar name={name || 'User'} avatarUrl={value} sizeClass="w-14 h-14" textClass="text-base" />
        <div className="flex-1 space-y-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{value ? 'Change Image' : 'Add Image'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {value && (
              <button
                type="button"
                onClick={() => {
                  onError?.(null);
                  onChange('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/70 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>
          <input
            type="url"
            placeholder="Or paste HTTPS image URL (https://...)"
            value={value.startsWith('data:') ? '' : value}
            onChange={(e) => {
              onError?.(null);
              onChange(e.target.value);
            }}
            className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
      </div>
    </div>
  );
}
