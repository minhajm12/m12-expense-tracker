'use client';

import { DataSyncTopic, DataChangeEventDetail } from './data-sync';

export interface CacheOptions {
  /**
   * Time in milliseconds during which cached data is considered completely fresh.
   * Within staleTime, cached data is returned instantly with zero network request.
   * Default: 30,000ms (30 seconds) for general data; 60,000ms for static metadata.
   */
  staleTime?: number;

  /**
   * Time in milliseconds after which an entry is purged from cache.
   * Default: 5 minutes (300,000ms).
   */
  cacheTime?: number;

  /**
   * Associated data sync topics that should invalidate this cached URL when mutated.
   */
  topics?: DataSyncTopic[];

  /**
   * Explicitly force a network bypass to fetch fresh data.
   */
  force?: boolean;
}

interface CacheRecord<T = any> {
  data: T;
  timestamp: number;
  staleTime: number;
  cacheTime: number;
  userId: string | null;
  topics: DataSyncTopic[];
}

// In-memory cache store
const cacheStore = new Map<string, CacheRecord>();

// In-flight request deduplication map to prevent multiple concurrent identical HTTP calls
const inFlightRequests = new Map<string, Promise<any>>();

// Active current user identifier for multi-user isolation
let activeUserId: string | null = null;

export function setActiveUserForCache(userId: string | null): void {
  if (activeUserId !== userId) {
    // Switching users: purge entire cache to guarantee zero cross-user data leakage
    cacheStore.clear();
    inFlightRequests.clear();
    activeUserId = userId;
  }
}

export function clearApiCache(): void {
  cacheStore.clear();
  inFlightRequests.clear();
}

/**
 * Returns currently cached data synchronously if available for this URL and user.
 */
export function getCachedData<T = any>(url: string): { data: T; isStale: boolean } | null {
  const entry = cacheStore.get(url);
  if (!entry) return null;

  // Verify user ownership
  if (entry.userId && activeUserId && entry.userId !== activeUserId) {
    cacheStore.delete(url);
    return null;
  }

  const now = Date.now();
  const age = now - entry.timestamp;

  // If expired past cacheTime, purge
  if (age > entry.cacheTime) {
    cacheStore.delete(url);
    return null;
  }

  return {
    data: entry.data as T,
    isStale: age > entry.staleTime,
  };
}

/**
 * Invalidate cache entries matching specific data sync topics or URL patterns.
 */
export function invalidateCache(topics: DataSyncTopic[] = ['all']): void {
  if (topics.includes('all')) {
    cacheStore.clear();
    return;
  }

  const topicSet = new Set(topics);

  cacheStore.forEach((entry, url) => {
    // Invalidate if entry declared any matching topic
    const hasMatchingTopic = entry.topics.some((t: DataSyncTopic) => topicSet.has(t));

    // Also apply intelligent URL pattern heuristic invalidation
    let urlMatches = false;
    if (topicSet.has('transactions')) {
      urlMatches =
        url.includes('/api/v1/transactions') ||
        url.includes('/api/v1/analytics/dashboard') ||
        url.includes('/api/v1/reports') ||
        url.includes('/api/v1/categories/analytics') ||
        url.includes('/api/v1/accounts/total-cash');
    }
    if (topicSet.has('accounts')) {
      urlMatches =
        urlMatches ||
        url.includes('/api/v1/accounts') ||
        url.includes('/api/v1/analytics/dashboard');
    }
    if (topicSet.has('credit-cards')) {
      urlMatches =
        urlMatches ||
        url.includes('/api/v1/credit-cards') ||
        url.includes('/api/v1/analytics/dashboard');
    }
    if (topicSet.has('categories')) {
      urlMatches =
        urlMatches ||
        url.includes('/api/v1/categories') ||
        url.includes('/api/v1/reports');
    }
    if (topicSet.has('emi')) {
      urlMatches =
        urlMatches ||
        url.includes('/api/v1/emi') ||
        url.includes('/api/v1/analytics/dashboard');
    }
    if (topicSet.has('lending')) {
      urlMatches =
        urlMatches ||
        url.includes('/api/v1/lending-borrowing') ||
        url.includes('/api/v1/analytics/dashboard');
    }
    if (topicSet.has('todo')) {
      urlMatches = urlMatches || url.includes('/api/v1/todo');
    }

    if (hasMatchingTopic || urlMatches) {
      cacheStore.delete(url);
    }
  });
}

// Global listener for mutation events
if (typeof window !== 'undefined') {
  window.addEventListener('m12:data-mutated', ((event: CustomEvent<DataChangeEventDetail>) => {
    const topic = event.detail?.topic || 'all';
    invalidateCache([topic]);
  }) as EventListener);
}

/**
 * Centralized, deduplicated, user-isolated HTTP fetch with Stale-While-Revalidate caching.
 */
export async function cachedFetch<T = any>(
  url: string,
  fetchFn?: () => Promise<Response>,
  options: CacheOptions = {}
): Promise<T> {
  const {
    staleTime = 30000, // 30 seconds default freshness
    cacheTime = 300000, // 5 minutes retention
    topics = ['all'],
    force = false,
  } = options;

  // 1. Check if valid fresh cache exists
  if (!force) {
    const cached = getCachedData<T>(url);
    if (cached && !cached.isStale) {
      return cached.data;
    }
  }

  // 2. In-flight request deduplication
  if (inFlightRequests.has(url)) {
    return inFlightRequests.get(url)!;
  }

  // 3. Execute network fetch
  const defaultFetch = () =>
    fetch(url, {
      credentials: 'include',
    });

  const requestPromise = (async () => {
    try {
      const res = await (fetchFn ? fetchFn() : defaultFetch());
      if (!res.ok) {
        throw new Error(`Request failed with status ${res.status}`);
      }
      const json = await res.json();
      const resultData = json.data !== undefined ? json.data : json;
      if (json.pagination !== undefined && typeof resultData === 'object' && resultData !== null) {
        (resultData as any).pagination = json.pagination;
      }

      // Update cache
      cacheStore.set(url, {
        data: resultData,
        timestamp: Date.now(),
        staleTime,
        cacheTime,
        userId: activeUserId,
        topics,
      });

      return resultData as T;
    } finally {
      inFlightRequests.delete(url);
    }
  })();

  inFlightRequests.set(url, requestPromise);
  return requestPromise;
}
