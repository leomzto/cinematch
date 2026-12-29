import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppEnv } from '../config/env.schema';

interface MemoryEntry {
  value: string;
  expiresAt: number | null;
}

const MAX_MEMORY_ENTRIES = 5000;
const RECONNECT_BACKOFF_MS = 30_000;

@Injectable()
export class RedisService implements OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private readonly memoryFallback = new Map<string, MemoryEntry>();
  private client: Redis | null = null;
  private connectAttempted = false;
  private lastConnectAttemptAt = 0;
  private connectPromise: Promise<Redis | null> | null = null;
  private redisAvailable = false;
  private fallbackWarned = false;

  constructor(private readonly config: ConfigService<AppEnv, true>) {}

  private warnProductionFallbackOnce(reason: string): void {
    if (this.fallbackWarned) {
      return;
    }
    if (this.config.get('NODE_ENV', { infer: true }) === 'production') {
      this.fallbackWarned = true;
      this.logger.warn(
        `Redis indisponível em produção (${reason}); usando fallback em memória.`,
      );
    }
  }

  private getOrCreateClient(): Redis | null {
    if (this.client) {
      return this.client;
    }
    if (this.connectAttempted && Date.now() - this.lastConnectAttemptAt < RECONNECT_BACKOFF_MS) {
      return null;
    }
    this.connectAttempted = true;
    this.lastConnectAttemptAt = Date.now();

    const redisUrl = this.config.get('REDIS_URL', { infer: true });
    if (!redisUrl) {
      this.warnProductionFallbackOnce('REDIS_URL não configurada');
      return null;
    }

    try {
      const client = new Redis(redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 1000,
        retryStrategy: (times: number) => (times <= 2 ? Math.min(times * 250, 1000) : null),
      });

      client.on('ready', () => {
        this.redisAvailable = true;
      });

      client.on('close', () => {
        this.redisAvailable = false;
      });

      client.on('end', () => {
        this.redisAvailable = false;
        if (this.client === client) {
          this.client = null;
          this.connectAttempted = false;
        }
      });

      client.on('error', (err: Error) => {
        this.redisAvailable = false;
        this.warnProductionFallbackOnce(err.message);
        this.logger.debug(`Redis indisponível, usando fallback em memória: ${err.message}`);
      });

      this.client = client;
      return client;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.warnProductionFallbackOnce(msg);
      this.logger.debug(
        `Falha ao inicializar cliente Redis, usando fallback em memória: ${msg}`,
      );
      this.client = null;
      this.connectAttempted = false;
      return null;
    }
  }

  private async ensureConnected(): Promise<Redis | null> {
    const client = this.getOrCreateClient();
    if (!client) {
      return null;
    }
    if (client.status === 'ready') {
      this.redisAvailable = true;
      return client;
    }
    if (client.status === 'wait') {
      if (!this.connectPromise) {
        this.connectPromise = (async () => {
          try {
            await client.connect();
            this.redisAvailable = (client.status as string) === 'ready';
            return this.redisAvailable ? client : null;
          } catch (err) {
            this.redisAvailable = false;
            this.warnProductionFallbackOnce(err instanceof Error ? err.message : String(err));
            if ((client.status as string) !== 'end') {
              client.disconnect(false);
            }
            if (this.client === client) {
              this.client = null;
              this.connectAttempted = false;
            }
            return null;
          } finally {
            this.connectPromise = null;
          }
        })();
      }
      return this.connectPromise;
    }
    if (client.status === 'connecting' || client.status === 'reconnecting') {
      return this.connectPromise;
    }
    if (client.status === 'end') {
      this.client = null;
      this.connectAttempted = false;
    }
    return null;
  }

  private setMemoryFallback(key: string, entry: MemoryEntry): void {
    if (this.memoryFallback.has(key)) {
      this.memoryFallback.delete(key);
    } else if (this.memoryFallback.size >= MAX_MEMORY_ENTRIES) {
      const now = Date.now();
      for (const [k, existing] of this.memoryFallback.entries()) {
        if (existing.expiresAt !== null && now >= existing.expiresAt) {
          this.memoryFallback.delete(k);
        }
        if (this.memoryFallback.size < MAX_MEMORY_ENTRIES) break;
      }
      while (this.memoryFallback.size >= MAX_MEMORY_ENTRIES) {
        const oldestKey = this.memoryFallback.keys().next().value;
        if (oldestKey === undefined) break;
        this.memoryFallback.delete(oldestKey);
      }
    }
    this.memoryFallback.set(key, entry);
  }

  isRedisConnected(): boolean {
    return this.redisAvailable && this.client?.status === 'ready';
  }

  async get(key: string): Promise<string | null> {
    const client = await this.ensureConnected();
    if (client) {
      try {
        return await client.get(key);
      } catch {
        this.redisAvailable = false;
      }
    }

    const entry = this.memoryFallback.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAt !== null && Date.now() >= entry.expiresAt) {
      this.memoryFallback.delete(key);
      return null;
    }
    return entry.value;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const client = await this.ensureConnected();
    if (client) {
      try {
        if (ttlSeconds && ttlSeconds > 0) {
          await client.set(key, value, 'EX', ttlSeconds);
        } else {
          await client.set(key, value);
        }
        this.memoryFallback.delete(key);
        return;
      } catch {
        this.redisAvailable = false;
      }
    }

    const expiresAt = ttlSeconds && ttlSeconds > 0 ? Date.now() + ttlSeconds * 1000 : null;
    this.setMemoryFallback(key, { value, expiresAt });
  }

  async del(key: string): Promise<void> {
    const client = await this.ensureConnected();
    if (client) {
      try {
        await client.del(key);
      } catch {
        this.redisAvailable = false;
      }
    }
    this.memoryFallback.delete(key);
  }

  async getJson<T>(key: string): Promise<T | null> {
    const raw = await this.get(key);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  async setJson<T>(key: string, value: T, ttlSeconds?: number): Promise<void> {
    await this.set(key, JSON.stringify(value), ttlSeconds);
  }

  async onModuleDestroy(): Promise<void> {
    this.memoryFallback.clear();
    if (this.client) {
      try {
        if (this.client.status === 'ready' || this.client.status === 'connecting') {
          await this.client.quit();
        } else if (this.client.status !== 'end') {
          this.client.disconnect(false);
        }
      } catch {
        if (this.client.status !== 'end') {
          this.client.disconnect(false);
        }
      }
      this.client.removeAllListeners();
      this.client = null;
      this.redisAvailable = false;
    }
  }
}
