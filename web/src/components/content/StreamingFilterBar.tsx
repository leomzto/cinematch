'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Tv } from 'lucide-react';
import { getProviderLogoUrl } from '@/lib/api';
import { partitionStreamingProviders } from '@/lib/streaming-providers';
import type { StreamingProviderDto } from '@/lib/types';

interface StreamingFilterBarProps {
  providers: StreamingProviderDto[];
  selectedProviderIds: number[];
  myProviderIds?: number[];
  onChange: (nextProviderIds: number[]) => void;
  label?: string;
  compact?: boolean;
}

export function StreamingFilterBar({
  providers,
  selectedProviderIds,
  myProviderIds = [],
  onChange,
  label = 'Filtrar por streaming',
  compact = false,
}: StreamingFilterBarProps) {
  const [expanded, setExpanded] = useState(false);

  const { featured, others } = useMemo(
    () => partitionStreamingProviders(providers),
    [providers],
  );

  const selectedOthers = useMemo(
    () => others.filter((p) => selectedProviderIds.includes(p.id)),
    [others, selectedProviderIds],
  );

  const visibleProviders = expanded ? [...featured, ...others] : [...featured, ...selectedOthers];
  const hiddenCount = others.length - selectedOthers.length;

  const validMyIds = useMemo(() => {
    if (myProviderIds.length === 0) return [];
    const availableIds = new Set(providers.map((p) => p.id));
    return myProviderIds.filter((id) => availableIds.has(id));
  }, [myProviderIds, providers]);

  const usingMyStreamings =
    validMyIds.length > 0 &&
    selectedProviderIds.length === validMyIds.length &&
    validMyIds.every((id) => selectedProviderIds.includes(id));

  if (providers.length === 0) {
    return null;
  }

  function handleToggleProvider(id: number) {
    if (selectedProviderIds.includes(id)) {
      onChange(selectedProviderIds.filter((item) => item !== id));
    } else {
      onChange([...selectedProviderIds, id]);
    }
  }

  function handleToggleMyStreamings() {
    if (usingMyStreamings) {
      onChange([]);
    } else {
      onChange(validMyIds);
    }
  }

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Tv className="h-3.5 w-3.5 text-[var(--gold)]" aria-hidden="true" />
          <span>{label}</span>
        </span>

        <div className="flex flex-wrap items-center gap-2">
          {validMyIds.length > 0 ? (
            <button
              type="button"
              aria-pressed={usingMyStreamings}
              onClick={handleToggleMyStreamings}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                usingMyStreamings
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--primary-foreground)]'
                  : 'border-[var(--gold)]/40 bg-[var(--primary-tint)] text-[var(--gold)] hover:border-[var(--gold)]'
              }`}
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Meus streamings ({validMyIds.length})</span>
            </button>
          ) : null}

          {selectedProviderIds.length > 0 ? (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--gold)]"
            >
              Limpar
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {visibleProviders.map((provider) => {
          const selected = selectedProviderIds.includes(provider.id);
          const logoUrl = getProviderLogoUrl(provider.logoPath);
          return (
            <button
              key={provider.id}
              type="button"
              aria-pressed={selected}
              onClick={() => handleToggleProvider(provider.id)}
              className={`inline-flex items-center gap-1.5 rounded-[6px] border transition-colors ${
                compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'
              } font-medium ${
                selected
                  ? 'border-[var(--primary)] bg-[var(--primary-tint)] text-[var(--text)]'
                  : 'border-[var(--border)] bg-[var(--bg-muted)] text-[var(--text-muted)] hover:border-[var(--gold)]/45 hover:text-[var(--text)]'
              }`}
            >
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt=""
                  className="h-4 w-4 shrink-0 rounded-[3px] object-cover"
                />
              ) : null}
              <span>{provider.name}</span>
            </button>
          );
        })}

        {otherCountOrExpandedButton(others.length, expanded, hiddenCount, () =>
          setExpanded((prev) => !prev),
        )}
      </div>
    </div>
  );
}

function otherCountOrExpandedButton(
  othersCount: number,
  expanded: boolean,
  hiddenCount: number,
  onToggle: () => void,
) {
  if (othersCount === 0 || (!expanded && hiddenCount <= 0)) {
    return null;
  }
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)] transition-colors hover:border-[var(--gold)]/45 hover:text-[var(--text)]"
    >
      {expanded ? (
        <>
          <ChevronUp className="h-3 w-3" aria-hidden="true" />
          <span>Ver menos</span>
        </>
      ) : (
        <>
          <ChevronDown className="h-3 w-3" aria-hidden="true" />
          <span>Ver mais (+{hiddenCount})</span>
        </>
      )}
    </button>
  );
}
