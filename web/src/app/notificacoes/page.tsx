'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  BellOff,
  BellRing,
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  RefreshCw,
  Settings,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { NOTIFICATIONS_UPDATED_EVENT } from '@/components/layout/AppShell';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/context/AuthContext';
import {
  ApiError,
  activateReleaseAlert,
  deactivateReleaseAlert,
  deleteNotification,
  evaluateNotifications,
  getNotifications,
  getReleaseAlerts,
  getTmdbPosterUrl,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/lib/api';
import type {
  NotificationCategory,
  NotificationDto,
  ReleaseAlertItemDto,
} from '@/lib/types';

const CATEGORY_LABELS: Record<NotificationCategory, string> = {
  NEW_EPISODE: 'Novo episódio',
  NEW_SEASON: 'Nova temporada',
  RECOMMENDATION: 'Recomendação',
  UPCOMING_RELEASE: 'Lançamento futuro',
  COOP: 'Claquet Match',
  SYSTEM: 'Sistema',
};

const ALL_CATEGORIES: NotificationCategory[] = [
  'NEW_EPISODE',
  'NEW_SEASON',
  'UPCOMING_RELEASE',
  'RECOMMENDATION',
  'COOP',
  'SYSTEM',
];

function emitNotificationsUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(NOTIFICATIONS_UPDATED_EVENT));
  }
}

export default function NotificacoesPage() {
  const { isAuthenticated, isLoading: authLoading } = useAuth();

  const [tab, setTab] = useState<'inbox' | 'alerts'>('inbox');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [category, setCategory] = useState<NotificationCategory | 'ALL'>('ALL');
  const [page, setPage] = useState(1);
  const limit = 20;

  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [total, setTotal] = useState(0);

  const [releaseAlerts, setReleaseAlerts] = useState<
    Array<ReleaseAlertItemDto & { active: boolean }>
  >([]);

  const [loadingInbox, setLoadingInbox] = useState(false);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [busyId, setBusyId] = useState<string | number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const inboxSeqRef = useRef(0);

  const loadInbox = useCallback(async () => {
    if (!isAuthenticated) return;
    const seq = ++inboxSeqRef.current;
    setLoadingInbox(true);
    setError(null);
    try {
      const res = await getNotifications({
        unreadOnly: unreadOnly ? true : undefined,
        category: category === 'ALL' ? undefined : category,
        page,
        limit,
      });
      if (seq !== inboxSeqRef.current) return;
      setNotifications(res.items);
      setUnreadCount(res.unreadCount);
      setTotal(res.total);
    } catch (err) {
      if (seq !== inboxSeqRef.current) return;
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar as notificações.',
      );
    } finally {
      if (seq === inboxSeqRef.current) {
        setLoadingInbox(false);
      }
    }
  }, [isAuthenticated, unreadOnly, category, page]);

  const loadAlerts = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingAlerts(true);
    setError(null);
    try {
      const items = await getReleaseAlerts();
      setReleaseAlerts(items.map((item) => ({ ...item, active: true })));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível carregar os alertas de lançamento.',
      );
    } finally {
      setLoadingAlerts(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    setPage(1);
  }, [unreadOnly, category]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadInbox();
    }
  }, [isAuthenticated, loadInbox]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadAlerts();
    }
  }, [isAuthenticated, loadAlerts]);

  async function handleEvaluate() {
    setEvaluating(true);
    setError(null);
    setFeedback(null);
    try {
      await evaluateNotifications();
      await loadInbox();
      emitNotificationsUpdated();
      setFeedback('Verificação de novos lançamentos e episódios concluída!');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Não foi possível verificar novos lançamentos agora.',
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleMarkRead(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await markNotificationRead(id);
      setNotifications((prev) =>
        unreadOnly
          ? prev.filter((n) => n.id !== id)
          : prev.map((n) => (n.id === id ? { ...n, readAt: new Date().toISOString() } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      emitNotificationsUpdated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível marcar a notificação como lida.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setBusyId('ALL');
    setError(null);
    try {
      await markAllNotificationsRead();
      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        unreadOnly ? [] : prev.map((n) => ({ ...n, readAt: n.readAt ?? nowIso })),
      );
      setUnreadCount(0);
      emitNotificationsUpdated();
      setFeedback('Todas as notificações foram marcadas como lidas.');
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível marcar todas como lidas.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const target = notifications.find((n) => n.id === id);
      await deleteNotification(id);
      setNotifications((prev) => prev.filter((n) => n.id !== id));
      setTotal((prev) => Math.max(0, prev - 1));
      if (target && !target.readAt) {
        setUnreadCount((prev) => Math.max(0, prev - 1));
      }
      emitNotificationsUpdated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível excluir a notificação.',
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleAlert(contentId: number, currentActive: boolean) {
    setBusyId(contentId);
    setError(null);
    try {
      const res = currentActive
        ? await deactivateReleaseAlert(contentId)
        : await activateReleaseAlert(contentId);
      setReleaseAlerts((prev) =>
        prev.map((item) =>
          item.contentId === contentId ? { ...item, active: res.active } : item,
        ),
      );
      setFeedback(
        res.active
          ? 'Alerta de lançamento reativado.'
          : 'Alerta de lançamento desativado para este título.',
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível atualizar o alerta.',
      );
    } finally {
      setBusyId(null);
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
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para ver suas Notificações</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Acompanhe avisos de novos episódios, temporadas e lançamentos futuros dos seus títulos.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border-subtle)] pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="eyebrow">Caixa de entrada</p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="font-display flex items-center gap-2 text-3xl font-semibold tracking-[-0.015em] text-[var(--text)] sm:text-4xl">
              <Bell className="h-6 w-6 text-[var(--gold)]" aria-hidden="true" />
              Notificações &amp; Alertas
            </h1>
            {unreadCount > 0 ? (
              <Badge className="border-[var(--gold)]/50 bg-[var(--gold-tint)] text-[var(--gold)]">
                {unreadCount} {unreadCount === 1 ? 'não lida' : 'não lidas'}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm text-[var(--text-muted)]">
            Novos episódios, temporadas, recomendações e alertas de lançamento independentes por título.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            disabled={evaluating}
            onClick={() => void handleEvaluate()}
          >
            <Sparkles className={`h-4 w-4 text-[var(--gold)] ${evaluating ? 'animate-pulse' : ''}`} aria-hidden="true" />
            {evaluating ? 'Verificando...' : 'Verificar novos lançamentos/episódios'}
          </Button>
          <Link
            href="/configuracoes"
            className="inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-3.5 py-2.5 text-sm font-medium text-[var(--text)] hover:border-[var(--primary)]/60"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Preferências
          </Link>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border)] bg-[var(--bg-elevated)] p-3">
        <div role="tablist" aria-label="Abas de notificações" className="flex gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inbox'}
            onClick={() => setTab('inbox')}
            className={`rounded-[6px] px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'inbox'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Caixa de entrada ({total})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'alerts'}
            onClick={() => setTab('alerts')}
            className={`rounded-[6px] px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'alerts'
                ? 'bg-[var(--primary)] text-[var(--primary-foreground)]'
                : 'bg-[var(--bg-muted)] text-[var(--text-muted)] hover:text-[var(--text)]'
            }`}
          >
            Alertas de lançamento ({releaseAlerts.filter((a) => a.active).length})
          </button>
        </div>

        {tab === 'inbox' ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={unreadOnly}
              onClick={() => setUnreadOnly((prev) => !prev)}
              className={`rounded-[6px] border px-3 py-1.5 text-xs font-medium transition-colors ${
                unreadOnly
                  ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)]'
              }`}
            >
              Somente não lidas
            </button>

            <select
              aria-label="Filtrar por categoria"
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as NotificationCategory | 'ALL')
              }
              className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-1.5 text-xs text-[var(--text)]"
            >
              <option value="ALL">Todas as categorias</option>
              {ALL_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>

            <Button
              variant="secondary"
              disabled={unreadCount === 0 || busyId === 'ALL'}
              onClick={() => void handleMarkAllRead()}
              className="px-3 py-1.5 text-xs"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Marcar todas como lidas
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            disabled={loadingAlerts}
            onClick={() => void loadAlerts()}
            className="px-3 py-1.5 text-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingAlerts ? 'animate-spin' : ''}`} aria-hidden="true" />
            Atualizar alertas
          </Button>
        )}
      </div>

      {/* Tab Content */}
      {tab === 'inbox' ? (
        <div className="space-y-4">
          {loadingInbox && notifications.length === 0 ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando notificações...
            </Card>
          ) : notifications.length === 0 ? (
            <Card className="space-y-3 py-12 text-center">
              <p className="text-sm text-[var(--text-muted)]">
                Nenhuma notificação encontrada para os filtros selecionados.
              </p>
              <div className="flex justify-center">
                <Button variant="secondary" onClick={() => void handleEvaluate()} disabled={evaluating}>
                  <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  Verificar novos lançamentos/episódios
                </Button>
              </div>
            </Card>
          ) : (
            <ul className="space-y-3">
              {notifications.map((n) => {
                const isUnread = !n.readAt;
                const safeLink =
                  typeof n.link === 'string' && /^\/[^/\\]/.test(n.link) ? n.link : null;
                const targetLink = safeLink || (n.contentId ? `/conteudo/${n.contentId}` : null);
                return (
                  <li
                    key={n.id}
                    className={`flex flex-col justify-between gap-4 rounded-[8px] border p-4 sm:flex-row sm:items-center ${
                      isUnread
                        ? 'border-[var(--primary)]/40 bg-[var(--bg-elevated)]'
                        : 'border-[var(--border)] bg-[var(--bg-elevated)]/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {isUnread ? (
                          <span
                            className="inline-block h-2 w-2 rounded-full bg-[var(--primary)]"
                            aria-label="Não lida"
                          />
                        ) : null}
                        <Badge>{CATEGORY_LABELS[n.category] ?? n.category}</Badge>
                        <span className="text-xs text-[var(--text-muted)]">
                          {new Date(n.createdAt).toLocaleString('pt-BR')}
                        </span>
                      </div>

                      <h2 className="text-sm font-bold text-[var(--text)]">{n.title}</h2>
                      <p className="text-sm text-[var(--text-muted)]">{n.body}</p>

                      {targetLink ? (
                        <Link
                          href={targetLink}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--primary)] hover:underline"
                        >
                          Ver título relacionado
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {isUnread ? (
                        <Button
                          variant="secondary"
                          disabled={busyId === n.id}
                          onClick={() => void handleMarkRead(n.id)}
                          className="px-3 py-1.5 text-xs"
                        >
                          <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                          Marcar como lida
                        </Button>
                      ) : null}
                      <button
                        type="button"
                        aria-label={`Excluir notificação ${n.title}`}
                        disabled={busyId === n.id}
                        onClick={() => void handleDelete(n.id)}
                        className="rounded-[6px] border border-[var(--border)] p-2 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {totalPages > 1 ? (
            <div className="flex items-center justify-center gap-3 pt-2">
              <Button
                variant="secondary"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 text-xs"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Anterior
              </Button>
              <span className="text-xs text-[var(--text-muted)]">
                Página {page} de {totalPages}
              </span>
              <Button
                variant="secondary"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 text-xs"
              >
                Próxima
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <Card className="border-[var(--primary)]/20 bg-[var(--primary)]/5 p-4 text-xs text-[var(--text-muted)]">
            Os alertas de lançamento são independentes por título — você não precisa adicioná-los à
            Watchlist para ser avisado de estreias, novas temporadas ou novos episódios.
          </Card>

          {loadingAlerts ? (
            <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
              Carregando alertas de lançamento...
            </Card>
          ) : releaseAlerts.length === 0 ? (
            <Card className="space-y-3 py-12 text-center">
              <p className="text-sm text-[var(--text-muted)]">
                Você ainda não ativou alertas de lançamento em nenhum título.
              </p>
              <Link
                href="/busca"
                className="inline-flex rounded-[6px] bg-[var(--primary)] px-4 py-2 text-xs font-semibold text-[var(--primary-foreground)]"
              >
                Buscar títulos para acompanhar
              </Link>
            </Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {releaseAlerts.map((alert) => (
                <Card key={alert.contentId} className="flex flex-col justify-between gap-4 p-4">
                  <div className="flex gap-3">
                    <img
                      src={getTmdbPosterUrl(alert.content.posterPath, 'w342')}
                      alt={`Pôster de ${alert.content.title}`}
                      loading="lazy"
                      decoding="async"
                      className="h-28 w-20 shrink-0 rounded-[6px] border border-[var(--border)] object-cover"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge>{alert.content.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                        <BrAgeBadge age={alert.content.effectiveBrAge} />
                      </div>
                      <Link
                        href={`/conteudo/${alert.contentId}`}
                        className="line-clamp-2 text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                      >
                        {alert.content.title}
                      </Link>
                      <p className="text-xs text-[var(--text-muted)]">
                        {alert.content.releaseDate || alert.content.releaseYear || 'Data a confirmar'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Ativado em {new Date(alert.createdAt).toLocaleDateString('pt-BR')}
                      </p>
                    </div>
                  </div>

                  <Button
                    variant={alert.active ? 'secondary' : 'primary'}
                    disabled={busyId === alert.contentId}
                    onClick={() => void handleToggleAlert(alert.contentId, alert.active)}
                    fullWidth
                    className="py-2 text-xs"
                  >
                    {alert.active ? (
                      <>
                        <BellOff className="h-3.5 w-3.5 text-[var(--danger-text)]" aria-hidden="true" />
                        Desativar alerta
                      </>
                    ) : (
                      <>
                        <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                        Reativar alerta
                      </>
                    )}
                  </Button>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
