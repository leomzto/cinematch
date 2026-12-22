'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Clock, Crown, DoorOpen, Loader2, Plus, RefreshCw } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { useAuth } from '@/context/AuthContext';
import { ApiError, createCoopRoom, getCoopRooms, joinCoopRoom } from '@/lib/api';
import {
  computeRemainingAutoCloseMs,
  formatCountdownMmSs,
  type CoopRoomSummaryWithAutoClose,
} from '@/lib/coop-api';

export default function CoopLobbyPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [rooms, setRooms] = useState<CoopRoomSummaryWithAutoClose[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [copiedRoomCode, setCopiedRoomCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinAlias, setJoinAlias] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    setError(null);
    try {
      const list = await getCoopRooms();
      setRooms(list);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas salas do Claquet Match.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated) {
      void loadRooms();
    }
  }, [isAuthenticated, loadRooms]);

  useEffect(() => {
    const hasAutoClose = rooms.some((r) => r.status === 'OPEN' && Boolean(r.autoCloseAt));
    if (!hasAutoClose) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [rooms]);

  async function handleCreateRoom() {
    setCreating(true);
    setError(null);
    try {
      const room = await createCoopRoom();
      router.push(`/coop/${encodeURIComponent(room.code)}`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível criar a sala do Claquet Match.',
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleJoinRoom(event: React.FormEvent) {
    event.preventDefault();
    const normalizedCode = joinCode.trim().toUpperCase();
    if (!normalizedCode) {
      setError('Informe o código da sala para entrar.');
      return;
    }
    setJoining(true);
    setError(null);
    try {
      const room = await joinCoopRoom({
        code: normalizedCode,
        alias: joinAlias.trim() || undefined,
      });
      router.push(`/coop/${encodeURIComponent(room.code)}`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Não foi possível entrar na sala com esse código.',
      );
    } finally {
      setJoining(false);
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
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para usar o Claquet Match</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Crie salas privadas com amigos, votem em tempo real nos mesmos títulos e descubram os matches do grupo.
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

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="BOAS HISTÓRIAS FICAM MELHORES JUNTOS"
        title="Claquet Match — Cinema em Grupo"
        subtitle="Dois gostos. Uma escolha em tempo real que faz sentido para vocês."
        actions={
          <>
            <Button
              variant="secondary"
              disabled={loading}
              onClick={() => void loadRooms()}
              className="h-[42px] px-4 text-[12px]"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
              Atualizar salas
            </Button>
            <Button
              variant="primary"
              disabled={creating}
              onClick={() => void handleCreateRoom()}
              className="h-[42px] px-4 text-[12px]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {creating ? 'Criando...' : 'Nova sessão'}
            </Button>
          </>
        }
      />

      {/* Faixa 01 / 02 / 03 — Como funciona o Coop (Figma 08) */}
      <div className="grid gap-4 rounded-[8px] border border-[var(--border)]/70 bg-[var(--bg-elevated)] px-6 py-5 md:grid-cols-3">
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-bold text-[var(--gold)]">01</span>
          <span className="text-[12px] font-semibold text-[var(--text)]">
            Convide sua companhia
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-bold text-[var(--gold)]">02</span>
          <span className="text-[12px] font-semibold text-[var(--text)]">
            Descubram no mesmo ritmo
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-[13px] font-bold text-[var(--gold)]">03</span>
          <span className="text-[12px] font-semibold text-[var(--text)]">
            Encontrem uma escolha em comum
          </span>
        </div>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col justify-between space-y-5">
          <div className="space-y-2">
            <p className="eyebrow">ANFITRIÃO</p>
            <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
              Criar nova sala Claquet Match
            </h2>
            <p className="text-[13px] leading-relaxed text-[var(--text-muted)]">
              Gere um código exclusivo de convite, configure filtros da rodada (gêneros, tipo,
              classificação BR) e convide seu grupo.
            </p>
          </div>
          <Button onClick={() => void handleCreateRoom()} disabled={creating} fullWidth className="h-[44px]">
            {creating ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Plus className="h-4 w-4" aria-hidden="true" />
            )}
            {creating ? 'Criando sala...' : 'Criar sala agora'}
          </Button>
        </Card>

        <Card className="space-y-4">
          <div className="space-y-1">
            <p className="eyebrow">CONVIDADO</p>
            <h2 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
              Entrar com código
            </h2>
            <p className="text-[13px] text-[var(--text-muted)]">
              Digite o código compartilhado pelo anfitrião e, se desejar, um apelido para a sessão.
            </p>
          </div>

          <form onSubmit={(event) => void handleJoinRoom(event)} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Código da sala"
                name="roomCode"
                value={joinCode}
                onChange={(event) => setJoinCode(event.target.value.toUpperCase())}
                placeholder="Ex.: CINE42"
                required
              />
              <Input
                label="Apelido (opcional)"
                name="alias"
                value={joinAlias}
                onChange={(event) => setJoinAlias(event.target.value)}
                placeholder="Ex.: Pipoqueiro"
              />
            </div>

            <Button type="submit" variant="secondary" disabled={joining} fullWidth className="h-[44px]">
              {joining ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <DoorOpen className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
              )}
              {joining ? 'Entrando...' : 'Entrar na sala'}
            </Button>
          </form>
        </Card>
      </div>

      {/* Rooms list */}
      <section aria-labelledby="coop-rooms-heading" className="space-y-4">
        <h2 id="coop-rooms-heading" className="font-display text-[28px] font-medium text-[var(--text)]">
          Suas salas recentes
        </h2>

        {loading && rooms.length === 0 ? (
          <Card className="py-10 text-center text-[13px] text-[var(--text-muted)]">
            Carregando suas salas...
          </Card>
        ) : rooms.length === 0 ? (
          <Card className="py-10 text-center text-[13px] text-[var(--text-muted)]">
            Você ainda não participou de nenhuma sala no Claquet Match. Crie uma acima ou entre com um código!
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {rooms.map((room) => {
              const isOwner = room.isOwner ?? (user?.id ? room.ownerId === user.id : false);
              const autoCloseRemainingMs =
                room.status === 'OPEN'
                  ? computeRemainingAutoCloseMs(room.autoCloseAt, 0, nowMs)
                  : null;
              return (
                <Card key={room.id} className="flex flex-col justify-between space-y-4 p-5">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-lg font-bold tracking-wider text-[var(--gold)]">
                        {room.code}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isOwner ? (
                          <Badge className="border-[var(--gold)]/40 bg-[var(--gold-tint)] text-[var(--gold)]">
                            <Crown className="mr-1 h-3 w-3" aria-hidden="true" />
                            Anfitrião
                          </Badge>
                        ) : null}
                        <Badge
                          className={
                            room.status === 'OPEN'
                              ? 'border-emerald-500/40 text-emerald-400'
                              : 'border-[var(--border)] text-[var(--text-muted)]'
                          }
                        >
                          {room.status === 'OPEN' ? 'Aberta' : 'Encerrada'}
                        </Badge>
                        {autoCloseRemainingMs !== null ? (
                          <Badge className="border-[var(--gold)]/40 bg-[var(--gold-tint)] text-[var(--gold)]">
                            <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
                            Encerra em {formatCountdownMmSs(autoCloseRemainingMs)}
                          </Badge>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-1 text-xs text-[var(--text-muted)]">
                      <p>Criada em {new Date(room.createdAt).toLocaleString('pt-BR')}</p>
                      {typeof (room.activeParticipantsCount ?? room.participantCount) === 'number' ? (
                        <p>{room.activeParticipantsCount ?? room.participantCount} participante(s)</p>
                      ) : null}
                      {(room.activeRound?.number ?? room.activeRoundNumber) ? (
                        <p>Rodada atual: #{room.activeRound?.number ?? room.activeRoundNumber}</p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                          void navigator.clipboard
                            .writeText(room.code)
                            .then(() => {
                              setCopiedRoomCode(room.code);
                              window.setTimeout(() => setCopiedRoomCode(null), 2000);
                            })
                            .catch(() => {});
                        }
                      }}
                      className="inline-flex h-[40px] items-center justify-center rounded-[6px] border border-[var(--border)] bg-[var(--bg-elevated)] px-3 text-[12px] font-semibold text-[var(--text-muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                    >
                      {copiedRoomCode === room.code ? 'Copiado!' : 'Copiar código'}
                    </button>
                    <Link
                      href={`/coop/${encodeURIComponent(room.code)}`}
                      className="inline-flex h-[40px] items-center justify-center gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-4 text-[12px] font-bold text-[var(--text)] transition-colors hover:border-[var(--gold)]/50"
                    >
                      Abrir sala
                      <ArrowRight className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                    </Link>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
