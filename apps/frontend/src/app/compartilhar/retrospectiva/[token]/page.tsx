'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Award, Lock } from 'lucide-react';
import { RetrospectiveSnapshotView } from '@/components/retrospective/RetrospectiveSnapshotView';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ApiError, getSharedRetrospective } from '@/lib/api';
import type { SharedRetrospectiveDto } from '@/lib/types';

export default function SharedRetrospectivePage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? '';

  const [data, setData] = useState<SharedRetrospectiveDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError('Link de compartilhamento inválido.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    getSharedRetrospective(token)
      .then((res) => {
        if (!cancelled) {
          setData(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Esta retrospectiva compartilhada não foi encontrada ou o link foi revogado.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  if (loading) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando retrospectiva compartilhada...
      </Card>
    );
  }

  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <AlertBanner
          variant="error"
          message={error ?? 'Retrospectiva compartilhada indisponível.'}
        />
        <Link
          href="/"
          className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
        >
          Ir para o início do CineMatch
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">
            <Lock className="mr-1 h-3 w-3" aria-hidden="true" />
            Retrospectiva compartilhada (somente leitura)
          </Badge>
          <Badge>{data.year}</Badge>
        </div>

        <div className="flex items-start gap-3">
          <div className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--gold-tint)] text-[var(--gold)]">
            <Award className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              Retrospectiva CineMatch {data.year}
              {data.displayName ? ` — ${data.displayName}` : ''}
            </h1>
            {data.generatedAt ? (
              <p className="mt-1 text-xs text-[var(--text-muted)]">
                Gerada em {new Date(data.generatedAt).toLocaleDateString('pt-BR')}
              </p>
            ) : null}
          </div>
        </div>
      </Card>

      <RetrospectiveSnapshotView snapshot={data.snapshot} />
    </div>
  );
}
