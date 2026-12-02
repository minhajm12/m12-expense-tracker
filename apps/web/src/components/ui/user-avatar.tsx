'use client';

import React, { useEffect, useState } from 'react';
import { User as UserIcon } from 'lucide-react';
import { UserProfile } from '@finora/shared';
import { authFetch, getApiUrl } from '@/lib/api-client';
import { cn } from '@/lib/utils';

// In-memory objectURL cache keyed by userId + versioned image URL so image replacement immediately invalidates
const avatarBlobCache = new Map<string, string>();
const inflightRequests = new Map<string, Promise<string | null>>();

export function clearAvatarBlobCache() {
  avatarBlobCache.forEach((blobUrl) => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // Ignore revoke errors
    }
  });
  avatarBlobCache.clear();
  inflightRequests.clear();
}

async function fetchAuthenticatedAvatar(cacheKey: string, pathUrl: string): Promise<string | null> {
  const existing = avatarBlobCache.get(cacheKey);
  if (existing) return existing;

  const inflight = inflightRequests.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const fullUrl = pathUrl.startsWith('http') ? pathUrl : `${getApiUrl()}${pathUrl}`;
      const res = await authFetch(fullUrl, { cache: 'no-store' });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob || blob.size === 0) return null;
      const objectUrl = URL.createObjectURL(blob);
      avatarBlobCache.set(cacheKey, objectUrl);
      return objectUrl;
    } catch {
      return null;
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  inflightRequests.set(cacheKey, promise);
  return promise;
}

export function getUserInitials(name?: string | null): string {
  if (!name || !name.trim()) return '';
  return name
    .trim()
    .split(/\s+/)
    .map((part) => part[0] || '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

interface UserAvatarProps {
  user?: Pick<UserProfile, 'id' | 'fullName' | 'hasProfileImage' | 'profileImageUrl'> | null;
  previewUrl?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-9 w-9 text-xs',
  lg: 'h-16 w-16 text-lg',
  xl: 'h-24 w-24 text-2xl',
};

export function UserAvatar({
  user,
  previewUrl,
  size = 'md',
  className,
}: UserAvatarProps) {
  const imageUrl = user?.hasProfileImage && user?.profileImageUrl ? user.profileImageUrl : null;
  const cacheKey = user?.id && imageUrl ? `${user.id}:${imageUrl}` : '';

  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (previewUrl) return previewUrl;
    if (cacheKey && avatarBlobCache.has(cacheKey)) {
      return avatarBlobCache.get(cacheKey) || null;
    }
    return null;
  });
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
    if (previewUrl) {
      setResolvedSrc(previewUrl);
      return;
    }

    if (!cacheKey || !imageUrl) {
      setResolvedSrc(null);
      return;
    }

    const cached = avatarBlobCache.get(cacheKey);
    if (cached) {
      setResolvedSrc(cached);
      return;
    }

    let cancelled = false;
    fetchAuthenticatedAvatar(cacheKey, imageUrl).then((objectUrl) => {
      if (!cancelled) {
        setResolvedSrc(objectUrl);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, imageUrl, previewUrl]);

  const initials = getUserInitials(user?.fullName);

  return (
    <div
      className={cn(
        'relative flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-purple-500/30 bg-purple-500/15 font-bold text-purple-300 select-none',
        SIZE_CLASSES[size],
        className
      )}
    >
      {resolvedSrc && !imgError ? (
        <img
          src={resolvedSrc}
          alt={user?.fullName ? `${user.fullName} profile photo` : 'User avatar'}
          className="h-full w-full object-cover"
          onError={() => setImgError(true)}
        />
      ) : initials ? (
        <span>{initials}</span>
      ) : (
        <UserIcon className="h-1/2 w-1/2" />
      )}
    </div>
  );
}
