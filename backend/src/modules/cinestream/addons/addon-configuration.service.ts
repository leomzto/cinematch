import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { AddonSecurityService } from './addon-security.service';

export interface AddonPreferenceInput {
  enabled?: boolean;
  priority?: number;
  config?: Record<string, string>;
}

@Injectable()
export class AddonConfigurationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly security: AddonSecurityService,
  ) {}

  async getUserPreferencesMap(userId: string | null) {
    if (!userId) return new Map<string, { enabled: boolean; priority: number }>();

    const rows = await this.prisma.userCineStreamAddonPreference.findMany({
      where: { userId },
      select: { addonId: true, enabled: true, priority: true },
    });

    return new Map(
      rows.map((r) => [r.addonId, { enabled: r.enabled, priority: r.priority }]),
    );
  }

  async upsertUserPreference(
    userId: string,
    addonId: string,
    input: AddonPreferenceInput,
  ) {
    const existing = await this.prisma.userCineStreamAddonPreference.findUnique({
      where: { userId_addonId: { userId, addonId } },
    });

    let configEnc = existing?.configEnc ?? null;
    if (input.config !== undefined) {
      configEnc = this.security.encryptSecret(JSON.stringify(input.config));
    }

    return this.prisma.userCineStreamAddonPreference.upsert({
      where: { userId_addonId: { userId, addonId } },
      create: {
        userId,
        addonId,
        enabled: input.enabled ?? true,
        priority: input.priority ?? 100,
        configEnc,
      },
      update: {
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.config !== undefined ? { configEnc } : {}),
      },
    });
  }

  async getDecryptedConfig(userId: string, addonId: string): Promise<Record<string, string>> {
    const pref = await this.prisma.userCineStreamAddonPreference.findUnique({
      where: { userId_addonId: { userId, addonId } },
      select: { configEnc: true },
    });
    if (!pref?.configEnc) return {};
    try {
      const json = this.security.decryptSecret(pref.configEnc);
      const parsed = JSON.parse(json) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
      return {};
    } catch {
      return {};
    }
  }
}
