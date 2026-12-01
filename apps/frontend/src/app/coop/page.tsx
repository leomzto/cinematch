'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Clock, Crown, DoorOpen, Loader2, Plus, RefreshCw, Users } from 'lucide-react';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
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
        err instanceof ApiError ? err.message : 'Não foi possível carregar suas salas Coop.',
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
        err instanceof ApiError ? err.message : 'Não foi possível criar a sala Coop.',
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
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para usar o Modo Coop</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Crie salas privadas com amigos, votem em tempo real nos mesmos títulos e descubram os matches do grupo.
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

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-[var(--text)] sm:text-3xl">
            <Users className="h-6 w-6 text-[var(--primary)]" aria-hidden="true" />
            Modo Coop — Cinema em Grupo
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            Salas privadas em tempo real via Socket.IO com cálculo de quórum e matches sincronizados.
          </p>
        </div>

        <Button
          variant="secondary"
          disabled={loading}
          onClick={() => void loadRooms()}
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
          Atualizar salas
        </Button>
      </div>

      {error ? <AlertBanner variant="error" message={error} /> : null}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="flex flex-col justify-between space-y-4">
          <div className="space-y-2">
            <Badge className="border-[var(--primary)]/40 text-[var(--primary)]">Anfitrião</Badge>
            <h2 className="text-xl font-bold text-[var(--text)]">Criar nova sala Coop</h2>
            <p className="text-sm leading-relaxed text-[var(--text-muted)]">
              Gere um código exclusivo de convite, configure filtros da rodada (gêneros, tipo,
              classificação BR) e convide seu grupo.
            </p>
          </div>
          <Button onClick={() => void handleCreateRoom()} disabled={creating} fullWidth>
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
            <Badge>Convidado</Badge>
            <h2 className="text-xl font-bold text-[var(--text)]">Entrar com código</h2>
            <p className="text-sm text-[var(--text-muted)]">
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

            <Button type="submit" variant="secondary" disabled={joining} fullWidth>
              {joining ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <DoorOpen className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
              )}
              {joining ? 'Entrando...' : 'Entrar na sala'}
            </Button>
          </form>
        </Card>
      </div>

      {/* Rooms list */}
      <section aria-labelledby="coop-rooms-heading" className="space-y-4">
        <h2 id="coop-rooms-heading" className="text-lg font-bold text-[var(--text)]">
          Suas salas recentes
        </h2>

        {loading && rooms.length === 0 ? (
          <Card className="py-10 text-center text-sm text-[var(--text-muted)]">
            Carregando suas salas...
          </Card>
        ) : rooms.length === 0 ? (
          <Card className="py-10 text-center text-sm text-[var(--text-muted)]">
            Você ainda não participou de nenhuma sala Coop. Crie uma acima ou entre com um código!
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
                      <span className="font-mono text-lg font-bold tracking-wider text-[var(--primary)]">
                        {room.code}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isOwner ? (
                          <Badge className="border-amber-500/40 text-amber-400">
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
                          <Badge className="border-amber-500/40 text-amber-400">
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

                  <Link
                    href={`/coop/${encodeURIComponent(room.code)}`}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-muted)] px-4 py-2 text-sm font-medium text-[var(--text)] transition-colors hover:border-[var(--primary)]/60"
                  >
                    Abrir sala
                    <ArrowRight className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  </Link>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
