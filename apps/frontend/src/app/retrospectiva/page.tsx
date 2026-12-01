'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { RetrospectiveSnapshotView } from '@/components/retrospective/RetrospectiveSnapshotView';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  generateRetrospective,
  getRetrospective,
  getRetrospectiveImageBlob,
  getRetrospectivePdfBlob,
  getStatsOverview,
  revokeRetrospectiveShare,
  shareRetrospective,
  triggerBlobDownload,
} from '@/lib/api';
import type { RetrospectiveDto } from '@/lib/types';

export default function RetrospectivaPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const currentYear = new Date().getUTCFullYear();

  const [year, setYear] = useState<number>(currentYear);
  const [availableYears, setAvailableYears] = useState<number[]>([currentYear]);
  const [retro, setRetro] = useState<RetrospectiveDto | null>(null);
  const [imageObjectUrl, setImageObjectUrl] = useState<string | null>(null);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);

  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const clearPreviewImage = useCallback(() => {
    setImageObjectUrl((prev) => {
      if (prev && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev);
      }
      return null;
    });
    setImageBlob(null);
  }, []);

  useEffect(() => {
    return () => {
      if (imageObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(imageObjectUrl);
      }
    };
  }, [imageObjectUrl]);

  const loadImageCard = useCallback(
    async (targetYear: number) => {
      clearPreviewImage();
      try {
        const res = await getRetrospectiveImageBlob(targetYear);
        setImageBlob(res.blob);
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          setImageObjectUrl(URL.createObjectURL(res.blob));
        }
      } catch {
        // Image may not be generated yet or failed silently
      }
    },
    [clearPreviewImage],
  );

  const loadRetrospective = useCallback(
    async (targetYear: number) => {
      if (!isAuthenticated) return;
      setLoading(true);
      setError(null);
      try {
        const [data, stats] = await Promise.all([
          getRetrospective(targetYear),
          getStatsOverview(targetYear).catch(() => null),
        ]);
        if (stats?.availableYears?.length) {
          const merged = new Set([currentYear, ...stats.availableYears]);
          setAvailableYears(Array.from(merged).sort((a, b) => b - a));
        }
        setRetro(data);
        if (data.status === 'DONE') {
          await loadImageCard(targetYear);
        } else {
          clearPreviewImage();
        }
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 404) {
          setRetro(null);
          clearPreviewImage();
        } else {
          setError(
            err instanceof ApiError
              ? err.message
              : 'Não foi possível carregar a retrospectiva deste ano.',
          );
        }
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, currentYear, loadImageCard, clearPreviewImage],
  );

  useEffect(() => {
    if (isAuthenticated) {
      void loadRetrospective(year);
    }
  }, [isAuthenticated, year, loadRetrospective]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear, currentYear - 1, currentYear - 2, ...availableYears]);
    return Array.from(set).sort((a, b) => b - a);
  }, [currentYear, availableYears]);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    setFeedback(null);
    try {
      const generated = await generateRetrospective(year);
      setRetro(generated);
      if (generated.status === 'DONE') {
        await loadImageCard(year);
      }
      setFeedback(`Retrospectiva de ${year} gerada com sucesso!`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível gerar a retrospectiva.',
      );
    } finally {
      setGenerating(false);
    }
  }

  async function handleDownloadPng() {
    setError(null);
    try {
      if (imageBlob) {
        triggerBlobDownload(imageBlob, `cinematch-retrospectiva-${year}.png`);
        return;
      }
      const res = await getRetrospectiveImageBlob(year);
      triggerBlobDownload(res.blob, res.filename || `cinematch-retrospectiva-${year}.png`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível baixar o cartão PNG.',
      );
    }
  }

  async function handleDownloadPdf() {
    setDownloadingPdf(true);
    setError(null);
    try {
      const res = await getRetrospectivePdfBlob(year);
      triggerBlobDownload(res.blob, res.filename || `cinematch-retrospectiva-${year}.pdf`);
      setFeedback(`PDF da retrospectiva ${year} baixado.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível baixar o PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleShare() {
    setSharing(true);
    setError(null);
    try {
      const res = await shareRetrospective(year);
      setRetro((prev) =>
        prev
          ? {
              ...prev,
              shareToken: res.shareToken,
              sharePath: res.sharePath,
            }
          : prev,
      );
      setFeedback('Link privado de compartilhamento gerado!');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível gerar o link compartilhável.',
      );
    } finally {
      setSharing(false);
    }
  }

  async function handleRevokeShare() {
    setSharing(true);
    setError(null);
    try {
      await revokeRetrospectiveShare(year);
      setRetro((prev) =>
        prev
          ? {
              ...prev,
              shareToken: null,
              sharePath: null,
            }
          : prev,
      );
      setFeedback('Link de compartilhamento revogado.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível revogar o compartilhamento.',
      );
    } finally {
      setSharing(false);
    }
  }

  async function handleCopyShareLink() {
    if (!retro?.shareToken) return;
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/compartilhar/retrospectiva/${retro.shareToken}`
        : `/compartilhar/retrospectiva/${retro.shareToken}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setFeedback('Link da retrospectiva copiado para a área de transferência!');
      }
    } catch {
      setFeedback('Copie o link exibido abaixo.');
    }
  }

  if (authLoading) {
    return (
      <div className="mx-auto max-w-2xl py-12 text-center text-sm text-[var(--text-muted)]">
        Carregando sessão...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <Card className="mx-auto max-w-lg space-y-4 text-center">
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para gerar sua Retrospectiva</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Crie seu cartão visual anual em PNG/PDF e compartilhe seus destaques de cinema e séries.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="rounded-xl bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const publicShareHref = retro?.shareToken
    ? `/compartilhar/retrospectiva/${retro.shareToken}`
    : null;
  const fullShareUrl =
    publicShareHref && typeof window !== 'undefined'
      ? `${window.location.origin}${publicShareHref}`
      : publicShareHref;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="eyebrow">Resumo em cartaz</p>
          <h1 className="font-display mt-1 flex items-center gap-2 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
            <Award className="h-6 w-6 text-[var(--gold)]" aria-hidden="true" />
            Retrospectiva Anual
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Gere o resumo visual do seu ano no CineMatch em PNG, PDF ou link compartilhável.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="retro-year-select" className="text-xs font-medium text-[var(--text-muted)]">
            Ano:
          </label>
          <select
            id="retro-year-select"
            aria-label="Selecionar ano da retrospectiva"
            value={year}
            onChange={(event) => setYear(Number(event.target.value))}
            className="rounded-xl border border-[var(--border)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--text)]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <Button onClick={() => void handleGenerate()} disabled={generating}>
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            )}
            {generating ? 'Gerando...' : 'Gerar retrospectiva'}
          </Button>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {loading ? (
        <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
          Carregando retrospectiva de {year}...
        </Card>
      ) : !retro || retro.status !== 'DONE' ? (
        <Card className="space-y-4 py-10 text-center">
          <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--bg-muted)] text-[var(--primary)]">
            <Award className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-[var(--text)]">
              Retrospectiva de {year} ainda não gerada
            </h2>
            <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
              {retro?.status === 'FAILED'
                ? 'A última tentativa falhou. Clique abaixo para gerar novamente.'
                : retro?.status === 'PROCESSING' || retro?.status === 'PENDING'
                  ? `Status atual: ${retro.status}. Você pode atualizar ou gerar novamente.`
                  : `Clique em "Gerar retrospectiva" para consolidar seus dados de ${year} em imagem PNG e PDF.`}
            </p>
          </div>
          <div className="flex justify-center gap-2">
            <Button onClick={() => void handleGenerate()} disabled={generating}>
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Gerar retrospectiva de {year}
            </Button>
            <Button variant="secondary" onClick={() => void loadRetrospective(year)}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Atualizar status
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Status + Downloads + Share */}
          <div className="grid gap-6 lg:grid-cols-12">
            <Card className="space-y-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text)]">
                  <ImageIcon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Cartão Visual ({year})
                </h2>
                <Badge className="border-emerald-500/40 text-emerald-400">Pronta</Badge>
              </div>

              {imageObjectUrl ? (
                <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg)]">
                  <img
                    src={imageObjectUrl}
                    alt={`Retrospectiva CineMatch ${year}`}
                    className="h-auto w-full object-contain"
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--bg)] p-8 text-center text-xs text-[var(--text-muted)]">
                  Pré-visualização da imagem PNG pronta para download.
                </div>
              )}

              {retro.generatedAt ? (
                <p className="text-xs text-[var(--text-muted)]">
                  Gerada em {new Date(retro.generatedAt).toLocaleString('pt-BR')}
                </p>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => void handleDownloadPng()}>
                  <Download className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Baixar PNG
                </Button>
                <Button
                  variant="secondary"
                  disabled={downloadingPdf}
                  onClick={() => void handleDownloadPdf()}
                >
                  <FileText className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  {downloadingPdf ? 'Baixando PDF...' : 'Baixar PDF'}
                </Button>
              </div>
            </Card>

            <div className="space-y-6 lg:col-span-7">
              {/* Share Card (RF135) */}
              <Card className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text)]">
                      <Link2 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                      Compartilhamento privado
                    </h2>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
                      O link público exibe apenas o resumo anual da retrospectiva, sem notas privadas ou motivos de recomendação.
                    </p>
                  </div>
                </div>

                {retro.shareToken && fullShareUrl ? (
                  <div className="space-y-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                    <p className="break-all font-mono text-xs text-[var(--text)]">{fullShareUrl}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => void handleCopyShareLink()}
                        className="px-3 py-1.5 text-xs"
                      >
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copiar link
                      </Button>
                      {publicShareHref ? (
                        <Link
                          href={publicShareHref}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          Abrir página pública
                        </Link>
                      ) : null}
                      <Button
                        variant="ghost"
                        disabled={sharing}
                        onClick={() => void handleRevokeShare()}
                        className="px-3 py-1.5 text-xs text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Revogar link
                      </Button>
                    </div>
                  </div>
                ) : (
                  <Button variant="secondary" disabled={sharing} onClick={() => void handleShare()}>
                    <Link2 className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                    {sharing ? 'Gerando link...' : 'Gerar link compartilhável'}
                  </Button>
                )}
              </Card>

              <RetrospectiveSnapshotView snapshot={retro.snapshot} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
