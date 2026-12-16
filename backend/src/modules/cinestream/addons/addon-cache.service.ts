import { Injectable } from '@nestjs/common';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_MAX_ENTRIES = 500;

@Injectable()
export class AddonCacheService {
  private readonly store = new Map<string, CacheEntry<unknown>>();

  get<T>(addonId: string, namespace: string, key: string): T | null {
    const fullKey = `${addonId}:${namespace}:${key}`;
    const entry = this.store.get(fullKey);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) {
      this.store.delete(fullKey);
      return null;
    }
    return entry.value as T;
  }

  set<T>(addonId: string, namespace: string, key: string, value: T, ttlMs: number): void {
    const fullKey = `${addonId}:${namespace}:${key}`;
    if (this.store.size >= DEFAULT_MAX_ENTRIES && !this.store.has(fullKey)) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(fullKey, {
      value,
      expiresAt: Date.now() + ttlMs,
    });
  }

  invalidateAddon(addonId: string): void {
    const prefix = `${addonId}:`;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
      }
    }
  }
}
