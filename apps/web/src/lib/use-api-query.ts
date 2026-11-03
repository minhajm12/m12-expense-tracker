'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { cachedFetch, getCachedData, CacheOptions } from './api-cache';
import { useDataSync, DataSyncTopic } from './data-sync';

export interface UseApiQueryOptions extends CacheOptions {
  enabled?: boolean;
  onSuccess?: (data: any) => void;
  onError?: (err: any) => void;
}

export interface UseApiQueryResult<T> {
  data: T | null;
  loading: boolean;
  isRevalidating: boolean;
  error: Error | null;
  refetch: (force?: boolean) => Promise<T | null>;
}

export function useApiQuery<T = any>(
  url: string | null,
  options: UseApiQueryOptions = {}
): UseApiQueryResult<T> {
  const {
    enabled = true,
    staleTime = 30000,
    cacheTime = 300000,
    topics = ['all'],
    force = false,
    onSuccess,
    onError,
  } = options;

  // Initialize state synchronously with cached data if available for instant render
  const cachedInitial = url ? getCachedData<T>(url) : null;
  const [data, setData] = useState<T | null>(cachedInitial ? cachedInitial.data : null);
  const [loading, setLoading] = useState<boolean>(!cachedInitial && enabled && Boolean(url));
  const [isRevalidating, setIsRevalidating] = useState<boolean>(Boolean(cachedInitial?.isStale));
  const [error, setError] = useState<Error | null>(null);

  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const currentRequestIdRef = useRef<number>(0);

  const executeFetch = useCallback(
    async (forceNetwork = false): Promise<T | null> => {
      if (!url || !enabled) return null;

      const requestId = ++currentRequestIdRef.current;
      const cached = getCachedData<T>(url);

      if (cached && !cached.isStale && !forceNetwork) {
        setData(cached.data);
        setLoading(false);
        setIsRevalidating(false);
        if (onSuccessRef.current) onSuccessRef.current(cached.data);
        return cached.data;
      }

      // If we already have cached data, keep displaying it and mark as revalidating
      if (cached) {
        setData(cached.data);
        setIsRevalidating(true);
      } else {
        setLoading(true);
      }

      try {
        const result = await cachedFetch<T>(url, undefined, {
          staleTime,
          cacheTime,
          topics,
          force: forceNetwork,
        });

        if (requestId === currentRequestIdRef.current) {
          setData(result);
          setError(null);
          setLoading(false);
          setIsRevalidating(false);
          if (onSuccessRef.current) onSuccessRef.current(result);
        }
        return result;
      } catch (err: any) {
        if (requestId === currentRequestIdRef.current) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setLoading(false);
          setIsRevalidating(false);
          if (onErrorRef.current) onErrorRef.current(err);
        }
        return null;
      }
    },
    [url, enabled, staleTime, cacheTime, topics]
  );

  useEffect(() => {
    if (enabled && url) {
      executeFetch(force);
    }
  }, [executeFetch, enabled, url, force]);

  // Automatically revalidate when mutation events fire for declared topics
  useDataSync(() => {
    if (enabled && url) {
      executeFetch(true);
    }
  }, topics);

  return {
    data,
    loading,
    isRevalidating,
    error,
    refetch: (forceRefresh = true) => executeFetch(forceRefresh),
  };
}
