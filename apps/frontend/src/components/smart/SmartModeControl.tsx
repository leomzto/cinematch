'use client';

import Link from 'next/link';
import { useId, useState, type ReactNode } from 'react';
import { Info, SlidersHorizontal, Sparkles } from 'lucide-react';
import { Switch } from '@/components/ui/Switch';
import type {
  ContentMix,
  ContentType,
  EraPreference,
  Level3,
  PopularityPreference,
  UserSettingsDto,
} from '@/lib/types';

export interface SmartModeControlProps {
  enabled: boolean;
  onToggle: (next: boolean) => void;
  settings: Partial<UserSettingsDto> | null;
  activeType?: ContentType;
  onUpdateSmartSettings: (patch: Partial<UserSettingsDto>) => Promise<void> | void;
  saving?: boolean;
  statusMessage?: string | null;
  errorMessage?: string | null;
  rightSlot?: ReactNode;
  showFooterLinks?: boolean;
  defaultFastConfigOpen?: boolean;
}

interface SmartPreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<UserSettingsDto>;
}

const SMART_PRESETS: SmartPreset[] = [
  {
    id: 'balanced',
    label: 'Equilibrado',
    description: 'Mistura seu gosto com boas novidades',
    patch: {
      personalizationLevel: 'MEDIUM',
      boldness: 'MEDIUM',
      eraPreference: 'BALANCED',
      moviePopularity: 'BALANCED',
      seriesPopularity: 'BALANCED',
      learningEnabled: true,
    },
  },
  {
    id: 'tailored',
    label: 'Sob medida',
    description: 'Mais fiel aos seus gêneros e favoritos',
    patch: {
      personalizationLevel: 'HIGH',
      boldness: 'LOW',
      moviePopularity: 'POPULAR',
      seriesPopularity: 'POPULAR',
      learningEnabled: true,
    },
  },
  {
    id: 'explore',
    label: 'Explorar novidades',
    description: 'Mais ousadia e títulos fora do óbvio',
    patch: {
      personalizationLevel: 'MEDIUM',
      boldness: 'HIGH',
      moviePopularity: 'OBSCURE',
      seriesPopularity: 'OBSCURE',
      learningEnabled: true,
    },
  },
];

const PERSONALIZATION_LABELS: Record<Level3, string> = {
  LOW: 'Baixa',
  MEDIUM: 'Média',
  HIGH: 'Alta',
};

const BOLDNESS_LABELS: Record<Level3, string> = {
  LOW: 'Conservador',
  MEDIUM: 'Equilibrado',
  HIGH: 'Ousado',
};

const POPULARITY_LABELS: Record<PopularityPreference, string> = {
  POPULAR: 'Populares',
  BALANCED: 'Equilibrado',
  OBSCURE: 'Alternativos',
};

const ERA_LABELS: Record<EraPreference, string> = {
  RECENT: 'Recentes',
  BALANCED: 'Equilibrado',
  CLASSIC: 'Clássicos',
};

const CONTENT_MIX_LABELS: Record<ContentMix, string> = {
  BALANCED: 'Equilibrado',
  PRIORITIZE_MOVIES: 'Priorizar filmes',
  PRIORITIZE_SERIES: 'Priorizar séries',
};

function FastConfigGroup<T extends string>({
  label,
  value,
  options,
  disabled,
  onSelect,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  disabled?: boolean;
  onSelect: (next: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <span className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5"
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onSelect(opt.value)}
              className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                active
                  ? 'bg-[var(--primary)] text-[var(--primary-foreground)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Reusable Modo SMART holder featuring an ON/OFF switch, descriptive status block,
 * and an expandable 1-click Fast Config panel.
 */
export function SmartModeControl({
  enabled,
  onToggle,
  settings,
  activeType,
  onUpdateSmartSettings,
  saving = false,
  statusMessage = null,
  errorMessage = null,
  rightSlot = null,
  showFooterLinks = true,
  defaultFastConfigOpen = false,
}: SmartModeControlProps) {
  const [fastConfigOpen, setFastConfigOpen] = useState(defaultFastConfigOpen);
  const [infoOpen, setInfoOpen] = useState(false);
  const descriptionId = useId();

  const personalization: Level3 = settings?.personalizationLevel ?? 'MEDIUM';
  const boldness: Level3 = settings?.boldness ?? 'MEDIUM';
  const eraPreference: EraPreference = settings?.eraPreference ?? 'BALANCED';
  const contentMix: ContentMix = settings?.contentMix ?? 'BALANCED';
  const learningEnabled: boolean = settings?.learningEnabled ?? true;
  const currentPopularity: PopularityPreference =
    activeType === 'SERIES'
      ? (settings?.seriesPopularity ?? 'BALANCED')
      : (settings?.moviePopularity ?? 'BALANCED');

  const popularityLabel =
    activeType === 'MOVIE'
      ? 'Popularidade (Filmes)'
      : activeType === 'SERIES'
        ? 'Popularidade (Séries)'
        : 'Popularidade';

  const handlePopularityChange = (next: PopularityPreference) => {
    if (activeType === 'MOVIE') {
      void onUpdateSmartSettings({ moviePopularity: next });
    } else if (activeType === 'SERIES') {
      void onUpdateSmartSettings({ seriesPopularity: next });
    } else {
      void onUpdateSmartSettings({ moviePopularity: next, seriesPopularity: next });
    }
  };

  const isPresetActive = (preset: SmartPreset): boolean => {
    const p = preset.patch;
    return (
      (p.personalizationLevel === undefined || p.personalizationLevel === personalization) &&
      (p.boldness === undefined || p.boldness === boldness) &&
      (p.eraPreference === undefined || p.eraPreference === eraPreference) &&
      (p.moviePopularity === undefined || p.moviePopularity === currentPopularity) &&
      (p.learningEnabled === undefined || p.learningEnabled === learningEnabled)
    );
  };

  return (
    <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-3">
      {/* Cabeçalho com Switch ON/OFF, toggle do Fast Config e ações extras */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-[var(--text)]">
            <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
            <span>Modo SMART</span>
          </div>

          <Switch
            checked={enabled}
            onChange={onToggle}
            ariaLabel="Alternar Modo SMART"
            ariaDescribedBy={infoOpen ? descriptionId : undefined}
            showStateLabel
          />

          <button
            type="button"
            aria-label="O que faz o Modo SMART?"
            aria-expanded={infoOpen}
            aria-controls={descriptionId}
            title="O que faz o Modo SMART?"
            onClick={() => setInfoOpen((prev) => !prev)}
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors ${
              infoOpen
                ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--text)]'
            }`}
          >
            <Info className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-expanded={fastConfigOpen}
            onClick={() => setFastConfigOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
              fastConfigOpen
                ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text)] hover:border-[var(--primary)]/60'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Configuração rápida</span>
          </button>
        </div>

        {rightSlot ? <div className="flex flex-wrap items-center gap-2">{rightSlot}</div> : null}
      </div>

      {/* Painel informativo expansível / tooltip sob demanda */}
      {infoOpen ? (
        <div
          id={descriptionId}
          role="region"
          aria-label="Detalhes do Modo SMART"
          className="space-y-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-xs text-[var(--text-muted)]"
        >
          <div className="flex items-start gap-2">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
            <p className="leading-relaxed">
              {enabled ? (
                <>
                  <strong className="text-[var(--text)]">Ativo:</strong> ordena os títulos usando
                  seu perfil de gosto (gêneros, elenco, franquias e histórico de swipes/avaliações)
                  combinado às suas preferências SMART.
                </>
              ) : (
                <>
                  <strong className="text-[var(--text)]">Desativado:</strong> exibe títulos variados
                  dentro dos filtros ativos, sem priorizar o seu perfil de gosto.
                </>
              )}
            </p>
          </div>

          {enabled ? (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Personalização: <strong>{PERSONALIZATION_LABELS[personalization]}</strong>
              </span>
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Ousadia: <strong>{BOLDNESS_LABELS[boldness]}</strong>
              </span>
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Popularidade: <strong>{POPULARITY_LABELS[currentPopularity]}</strong>
              </span>
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Época: <strong>{ERA_LABELS[eraPreference]}</strong>
              </span>
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Mix: <strong>{CONTENT_MIX_LABELS[contentMix]}</strong>
              </span>
              <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[var(--text)]">
                Aprendizado: <strong>{learningEnabled ? 'ON' : 'OFF'}</strong>
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Painel de Fast Config expansível */}
      {fastConfigOpen ? (
        <div className="space-y-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Ajustes rápidos de 1 clique
              </span>
              {saving ? (
                <span className="text-[11px] font-medium text-[var(--primary)]">
                  Salvando preferência...
                </span>
              ) : null}
            </div>
            <div
              role="group"
              aria-label="Presets rápidos do Modo SMART"
              className="grid gap-2 sm:grid-cols-3"
            >
              {SMART_PRESETS.map((preset) => {
                const active = isPresetActive(preset);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={saving}
                    aria-pressed={active}
                    onClick={() => void onUpdateSmartSettings(preset.patch)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--text)]'
                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                    }`}
                  >
                    <p className="text-xs font-semibold text-[var(--text)]">{preset.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">
                      {preset.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <FastConfigGroup
              label="Personalização"
              value={personalization}
              disabled={saving}
              onSelect={(next) => void onUpdateSmartSettings({ personalizationLevel: next })}
              options={[
                { value: 'LOW', label: 'Baixa' },
                { value: 'MEDIUM', label: 'Média' },
                { value: 'HIGH', label: 'Alta' },
              ]}
            />

            <FastConfigGroup
              label="Ousadia"
              value={boldness}
              disabled={saving}
              onSelect={(next) => void onUpdateSmartSettings({ boldness: next })}
              options={[
                { value: 'LOW', label: 'Conservador' },
                { value: 'MEDIUM', label: 'Equilibrado' },
                { value: 'HIGH', label: 'Ousado' },
              ]}
            />

            <FastConfigGroup
              label={popularityLabel}
              value={currentPopularity}
              disabled={saving}
              onSelect={handlePopularityChange}
              options={[
                { value: 'POPULAR', label: 'Populares' },
                { value: 'BALANCED', label: 'Equilibrado' },
                { value: 'OBSCURE', label: 'Alternativos' },
              ]}
            />

            <FastConfigGroup
              label="Época"
              value={eraPreference}
              disabled={saving}
              onSelect={(next) => void onUpdateSmartSettings({ eraPreference: next })}
              options={[
                { value: 'RECENT', label: 'Recentes' },
                { value: 'BALANCED', label: 'Equilibrado' },
                { value: 'CLASSIC', label: 'Clássicos' },
              ]}
            />

            <FastConfigGroup
              label="Mix de conteúdo"
              value={contentMix}
              disabled={saving}
              onSelect={(next) => void onUpdateSmartSettings({ contentMix: next })}
              options={[
                { value: 'BALANCED', label: 'Equilibrado' },
                { value: 'PRIORITIZE_MOVIES', label: 'Priorizar filmes' },
                { value: 'PRIORITIZE_SERIES', label: 'Priorizar séries' },
              ]}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-2.5">
            <div className="flex items-center gap-2.5 text-xs text-[var(--text)]">
              <Switch
                size="sm"
                checked={learningEnabled}
                disabled={saving}
                onChange={(next) => void onUpdateSmartSettings({ learningEnabled: next })}
                ariaLabel="Alternar aprendizado contínuo do Modo SMART"
                showStateLabel
              />
              <span>Aprender com novos swipes e avaliações</span>
            </div>

            {showFooterLinks ? (
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <Link
                  href="/perfil/gosto"
                  className="font-medium text-[var(--primary)] hover:underline"
                >
                  Ajustar perfil de gosto
                </Link>
                <Link
                  href="/configuracoes"
                  className="font-medium text-[var(--text-muted)] hover:text-[var(--text)] hover:underline"
                >
                  Todas as configurações
                </Link>
              </div>
            ) : null}
          </div>

          {errorMessage ? (
            <p className="text-xs font-medium text-[var(--danger-text)]">{errorMessage}</p>
          ) : statusMessage ? (
            <p className="text-xs font-medium text-[var(--success-text)]">{statusMessage}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
