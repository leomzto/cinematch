'use client';

import { RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_SUBTITLE_SETTINGS,
  type SubtitleBackground,
  type SubtitleEdgeStyle,
  type SubtitleFontFamily,
  type SubtitleFontSize,
  type SubtitlePosition,
  type SubtitleSettings,
} from '@/lib/cinestream-subtitle-settings';

export interface SubtitleOptionItem {
  key: string;
  label: string;
  code: string;
}

interface SubtitleSettingsPanelProps {
  settings: SubtitleSettings;
  onChange: (next: SubtitleSettings) => void;
  onClose: () => void;
  availableSubtitles?: SubtitleOptionItem[];
}

const COLOR_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Branco', value: '#ffffff' },
  { label: 'Amarelo', value: '#fde047' },
  { label: 'Ciano', value: '#67e8f9' },
  { label: 'Verde', value: '#86efac' },
  { label: 'Rosa', value: '#f9a8d4' },
];

const SIZE_OPTIONS: Array<{ label: string; value: SubtitleFontSize }> = [
  { label: 'P', value: 'sm' },
  { label: 'M', value: 'md' },
  { label: 'G', value: 'lg' },
  { label: 'XG', value: 'xl' },
];

const FONT_OPTIONS: Array<{ label: string; value: SubtitleFontFamily }> = [
  { label: 'Padrão', value: 'sans' },
  { label: 'Cinema', value: 'serif' },
  { label: 'Mono', value: 'mono' },
  { label: 'Casual', value: 'casual' },
];

const BG_OPTIONS: Array<{ label: string; value: SubtitleBackground }> = [
  { label: 'Sem fundo', value: 'none' },
  { label: 'Translúcido', value: 'semi' },
  { label: 'Escuro', value: 'dark' },
  { label: 'Sólido', value: 'solid' },
];

const EDGE_OPTIONS: Array<{ label: string; value: SubtitleEdgeStyle }> = [
  { label: 'Sombra', value: 'shadow' },
  { label: 'Contorno', value: 'outline' },
  { label: 'Nenhum', value: 'none' },
];

const POSITION_OPTIONS: Array<{ label: string; value: SubtitlePosition }> = [
  { label: 'Inferior', value: 'bottom' },
  { label: 'Média', value: 'lower-mid' },
  { label: 'Superior', value: 'top' },
];

export function getSubtitleStyleObject(
  settings: SubtitleSettings,
  isFullscreen: boolean,
): React.CSSProperties {
  const sizeMap: Record<SubtitleFontSize, string> = isFullscreen
    ? { sm: '1.15rem', md: '1.5rem', lg: '1.95rem', xl: '2.45rem' }
    : { sm: '0.85rem', md: '1.1rem', lg: '1.4rem', xl: '1.75rem' };

  const fontMap: Record<SubtitleFontFamily, string> = {
    sans: 'var(--font-sans, system-ui, -apple-system, sans-serif)',
    serif: 'Georgia, "Times New Roman", serif',
    mono: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    casual: '"Trebuchet MS", "Segoe UI", sans-serif',
  };

  const bgMap: Record<SubtitleBackground, string> = {
    none: 'transparent',
    semi: 'rgba(5, 8, 16, 0.55)',
    dark: 'rgba(5, 8, 16, 0.82)',
    solid: 'rgba(5, 8, 16, 0.98)',
  };

  const shadowMap: Record<SubtitleEdgeStyle, string> = {
    shadow: '0 2px 6px rgba(0,0,0,0.95), 0 0 2px rgba(0,0,0,0.9)',
    outline:
      '-1.5px -1.5px 0 #000, 1.5px -1.5px 0 #000, -1.5px 1.5px 0 #000, 1.5px 1.5px 0 #000, 0 2px 4px rgba(0,0,0,0.9)',
    none: 'none',
  };

  return {
    fontSize: sizeMap[settings.size],
    color: settings.color,
    fontFamily: fontMap[settings.fontFamily],
    backgroundColor: bgMap[settings.background],
    textShadow: shadowMap[settings.edgeStyle],
    lineHeight: 1.35,
  };
}

export function SubtitleSettingsPanel({
  settings,
  onChange,
  onClose,
  availableSubtitles = [],
}: SubtitleSettingsPanelProps) {
  const update = <K extends keyof SubtitleSettings>(key: K, value: SubtitleSettings[K]) => {
    onChange({ ...settings, [key]: value });
  };

  const adjustDelay = (delta: number) => {
    const next = Math.max(-30, Math.min(30, Math.round((settings.delaySeconds + delta) * 100) / 100));
    update('delaySeconds', next);
  };

  return (
    <div
      role="dialog"
      aria-label="Personalizar legendas"
      onClick={(e) => e.stopPropagation()}
      className="absolute bottom-20 right-3 z-40 max-h-[calc(100dvh-4rem)] w-[310px] max-w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-white/15 bg-[#0b1120]/95 p-4 text-xs text-slate-100 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.9)] backdrop-blur-xl sm:right-5 sm:w-[340px]"
    >
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
        <span className="text-xs font-bold tracking-wide text-white">
          Configurações de Legenda
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_SUBTITLE_SETTINGS)}
            title="Restaurar padrão"
            className="inline-flex touch-manipulation items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 py-1 text-[11px] text-slate-300 transition-colors hover:bg-white/15 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Padrão
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar configurações de legenda"
            className="inline-flex h-6 w-6 touch-manipulation items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Live Preview */}
      <div className="mb-3.5 flex min-h-[48px] items-center justify-center rounded-xl bg-gradient-to-br from-slate-900 to-black/90 px-3 py-2 text-center border border-white/5">
        <span
          className="rounded px-2 py-0.5 font-medium"
          style={getSubtitleStyleObject(settings, false)}
        >
          Prévia da legenda no Claquet TV+
        </span>
      </div>

      <div className="max-h-[260px] space-y-3 overflow-y-auto pr-1">
        {/* Delay / Atraso */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-slate-300">Sincronia / Atraso</span>
            <span className="font-mono text-[11px] font-semibold text-[var(--primary)]">
              {settings.delaySeconds > 0 ? `+${settings.delaySeconds.toFixed(2)}s` : `${settings.delaySeconds.toFixed(2)}s`}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => adjustDelay(-0.5)}
              className="touch-manipulation rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            >
              -0.5s
            </button>
            <button
              type="button"
              onClick={() => adjustDelay(-0.25)}
              className="touch-manipulation rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            >
              -0.25s
            </button>
            <button
              type="button"
              onClick={() => update('delaySeconds', 0)}
              className="flex-1 touch-manipulation rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            >
              0s
            </button>
            <button
              type="button"
              onClick={() => adjustDelay(0.25)}
              className="touch-manipulation rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            >
              +0.25s
            </button>
            <button
              type="button"
              onClick={() => adjustDelay(0.5)}
              className="touch-manipulation rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            >
              +0.5s
            </button>
          </div>
        </div>

        {/* Tamanho */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-300">Tamanho</span>
          <div className="grid grid-cols-4 gap-1.5">
            {SIZE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={settings.size === opt.value}
                onClick={() => update('size', opt.value)}
                className={`touch-manipulation rounded-lg border py-1 text-[11px] font-semibold transition-colors ${
                  settings.size === opt.value
                    ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Cor */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-300">Cor do texto</span>
          <div className="flex items-center gap-2">
            {COLOR_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={settings.color === opt.value}
                onClick={() => update('color', opt.value)}
                title={opt.label}
                aria-label={`Cor ${opt.label}`}
                className={`h-6 w-6 touch-manipulation rounded-full border-2 transition-transform hover:scale-110 ${
                  settings.color === opt.value
                    ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]/40'
                    : 'border-white/25'
                }`}
                style={{ backgroundColor: opt.value }}
              />
            ))}
          </div>
        </div>

        {/* Tipo de fonte */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-300">Tipo de fonte</span>
          <div className="grid grid-cols-4 gap-1.5">
            {FONT_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={settings.fontFamily === opt.value}
                onClick={() => update('fontFamily', opt.value)}
                className={`touch-manipulation rounded-lg border py-1 text-[11px] font-medium transition-colors ${
                  settings.fontFamily === opt.value
                    ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Fundo */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-300">Fundo</span>
          <div className="grid grid-cols-2 gap-1.5">
            {BG_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={settings.background === opt.value}
                onClick={() => update('background', opt.value)}
                className={`touch-manipulation rounded-lg border py-1 text-[11px] font-medium transition-colors ${
                  settings.background === opt.value
                    ? 'border-[var(--primary)] bg-[var(--primary)]/20 text-white'
                    : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Contorno & Posição */}
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-300">Contorno</span>
            <select
              aria-label="Contorno da legenda"
              value={settings.edgeStyle}
              onChange={(e) => update('edgeStyle', e.target.value as SubtitleEdgeStyle)}
              className="w-full rounded-lg border border-white/15 bg-[#121928] px-2 py-1.5 text-[11px] text-white focus:border-[var(--primary)] focus:outline-none"
            >
              {EDGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <span className="font-semibold text-slate-300">Posição</span>
            <select
              aria-label="Posição da legenda"
              value={settings.position}
              onChange={(e) => update('position', e.target.value as SubtitlePosition)}
              className="w-full rounded-lg border border-white/15 bg-[#121928] px-2 py-1.5 text-[11px] text-white focus:border-[var(--primary)] focus:outline-none"
            >
              {POSITION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Modo "O Que Ele Disse?" */}
        <div className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-2">
          <div className="min-w-0">
            <span className="block font-semibold text-slate-200">O Que Ele Disse?</span>
            <span className="block text-[10px] leading-tight text-slate-400">
              Voltar 10s/15s sem legenda ativa PT-BR por 15s
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.whatDidTheySayEnabled}
            aria-label="O Que Ele Disse?"
            onClick={() => update('whatDidTheySayEnabled', !settings.whatDidTheySayEnabled)}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
              settings.whatDidTheySayEnabled
                ? 'border-[var(--primary)] bg-[var(--primary)]'
                : 'border-white/20 bg-white/10'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                settings.whatDidTheySayEnabled ? 'translate-x-4' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        {/* Legenda Dupla (Secundária) */}
        <div className="space-y-1.5">
          <span className="font-semibold text-slate-300">Legenda Secundária (Legenda Dupla)</span>
          <select
            aria-label="Legenda secundária"
            value={settings.secondarySubtitleLanguage}
            onChange={(e) => update('secondarySubtitleLanguage', e.target.value)}
            className="w-full rounded-lg border border-white/15 bg-[#121928] px-2 py-1.5 text-[11px] text-white focus:border-[var(--primary)] focus:outline-none"
          >
            <option value="off">Desativada</option>
            {availableSubtitles.map((sub) => (
              <option key={sub.key} value={sub.key}>
                {sub.label}
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
