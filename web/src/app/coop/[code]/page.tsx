'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  Award,
  Check,
  Clock,
  Copy,
  Crown,
  Dices,
  DoorOpen,
  Heart,
  Lock,
  Play,
  RefreshCw,
  Shield,
  SkipForward,
  Sparkles,
  Star,
  StopCircle,
  ThumbsDown,
  ThumbsUp,
  UserMinus,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { BR_AGE_SCALE, formatBrAgeLabel } from '@claquet/shared';
import { AlertBanner } from '@/components/ui/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { BrAgeBadge } from '@/components/ui/BrAgeBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/context/AuthContext';
import { createCinePartySession } from '@/lib/social-api';
import {
  ApiError,
  chooseCoopRound,
  closeCoopRoom,
  endCoopRound,
  getApiOrigin,
  getCoopRoom,
  getGenres,
  getSocketAccessToken,
  getTmdbPosterUrl,
  joinCoopRoom,
  kickCoopParticipant,
  leaveCoopRoom,
  startCoopRound,
  transferCoopOwner,
  voteCoopRound,
} from '@/lib/api';
import {
  computeRemainingAutoCloseMs,
  formatCountdownMmSs,
  skipCoopRound,
  type CoopRoomDetailWithAutoClose,
} from '@/lib/coop-api';
import type {
  CoopChoiceMethod,
  GenreDto,
} from '@/lib/types';

const END_REASON_LABELS: Record<string, string> = {
  TARGET_REACHED: 'Meta de matches atingida',
  CATALOG_EXHAUSTED: 'Baralho finalizado',
  QUORUM_UNREACHABLE: 'Quórum inatingível',
  INSUFFICIENT_PARTICIPANTS: 'Participantes insuficientes',
  ROOM_CLOSED: 'Sala encerrada',
};

const COOP_SOCKET_EVENTS = [
  'room_updated',
  'participant_joined',
  'participant_left',
  'participant_kicked',
  'owner_transferred',
  'round_started',
  'vote_recorded',
  'pool_candidate_added',
  'match_found',
  'round_ended',
  'room_auto_close_scheduled',
  'choice_made',
  'room_closed',
] as const;

export default function CoopRoomPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const rawCodeParam = params?.code ?? '';
  let code = rawCodeParam.toUpperCase();
  try {
    code = decodeURIComponent(rawCodeParam).toUpperCase();
  } catch {
    code = rawCodeParam.toUpperCase();
  }
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [room, setRoom] = useState<CoopRoomDetailWithAutoClose | null>(null);
  const [genres, setGenres] = useState<GenreDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [socketStatus, setSocketStatus] = useState<'connected' | 'connecting' | 'disconnected'>('disconnected');
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [serverClockOffsetMs, setServerClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoCloseRefreshTriggeredRef = useRef(false);
  const lastAutoCloseKeyRef = useRef<string | null>(null);
  const autoCloseRetriesRef = useRef(0);
  const autoCloseRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Join prompt if user visits invite link directly without being in room
  const [joinAlias, setJoinAlias] = useState('');
  const [joining, setJoining] = useState(false);

  // Start round form
  const [targetMatches, setTargetMatches] = useState('3');
  const [filterType, setFilterType] = useState<'ALL' | 'MOVIE' | 'SERIES'>('ALL');
  const [selectedGenreIds, setSelectedGenreIds] = useState<number[]>([]);
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [maxBrAge, setMaxBrAge] = useState('');
  const [excludeWatched, setExcludeWatched] = useState(true);
  const [deckLimit, setDeckLimit] = useState('20');
  const [startingRound, setStartingRound] = useState(false);
  const [confirmModal, setConfirmModal] = useState<
    | { kind: 'end-round' }
    | { kind: 'kick'; participantId: string }
    | { kind: 'transfer'; participantId: string }
    | { kind: 'close-room' }
    | { kind: 'leave-room' }
    | null
  >(null);

  // Action states
  const [votingContentId, setVotingContentId] = useState<number | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [startingCineParty, setStartingCineParty] = useState(false);

  const socketRef = useRef<Socket | null>(null);

  const applyRoomSnapshot = useCallback((data: CoopRoomDetailWithAutoClose) => {
    setRoom(data);
    if (data.serverNow) {
      const parsedServer = Date.parse(data.serverNow);
      if (Number.isFinite(parsedServer)) {
        setServerClockOffsetMs(parsedServer - Date.now());
      }
    }
    const nextAutoCloseKey = data.autoCloseAt ?? null;
    if (data.status !== 'OPEN' || nextAutoCloseKey !== lastAutoCloseKeyRef.current) {
      autoCloseRefreshTriggeredRef.current = false;
      autoCloseRetriesRef.current = 0;
      if (autoCloseRetryTimerRef.current !== null) {
        clearTimeout(autoCloseRetryTimerRef.current);
        autoCloseRetryTimerRef.current = null;
      }
    }
    lastAutoCloseKeyRef.current = nextAutoCloseKey;
  }, []);

  const loadRoom = useCallback(
    async (silent = false) => {
      if (!isAuthenticated || !code) return;
      if (!silent) setLoading(true);
      try {
        const data = (await getCoopRoom(code)) as CoopRoomDetailWithAutoClose;
        applyRoomSnapshot(data);
        setError(null);
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Não foi possível carregar a sala do Claquet Match.',
        );
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isAuthenticated, code, applyRoomSnapshot],
  );

  useEffect(() => {
    if (isAuthenticated) {
      void loadRoom();
      getGenres().then(setGenres).catch(() => undefined);
    }
  }, [isAuthenticated, loadRoom]);

  // Socket.IO realtime subscription
  useEffect(() => {
    if (!isAuthenticated || !code) return;
    const origin = getApiOrigin();
    const socketUrl = origin ? `${origin}/coop` : '/coop';

    setSocketStatus('connecting');
    const socket = io(socketUrl, {
      path: '/socket.io/stream',
      auth: (cb) => {
        void getSocketAccessToken()
          .then((token) => cb({ token: token ?? '' }))
          .catch(() => cb({ token: '' }));
      },
      transports: ['polling', 'websocket'],
    });
    socketRef.current = socket;

    const handleConnect = () => {
      setSocketStatus('connected');
      socket.emit('join_room', { code });
    };

    const handleDisconnect = () => {
      setSocketStatus('disconnected');
    };

    const socketReloadTimerRef = { current: null as number | null };

    const handleEvent = (
      eventName: string,
      payload?: { autoCloseAt?: string; reason?: string },
    ) => {
      if (eventName === 'match_found') {
        setFeedback('Novo match encontrado pelo grupo!');
      } else if (eventName === 'pool_candidate_added') {
        setFeedback('Novo título adicionado ao baralho compartilhado!');
      } else if (eventName === 'room_auto_close_scheduled') {
        if (payload?.autoCloseAt) {
          setRoom((prev) => (prev ? { ...prev, autoCloseAt: payload.autoCloseAt } : prev));
        }
        setFeedback(
          'Meta atingida! A sala será encerrada automaticamente em 10 minutos se nenhuma nova rodada for iniciada.',
        );
      } else if (eventName === 'choice_made') {
        setFeedback('Título escolhido para a rodada!');
      } else if (eventName === 'room_closed') {
        setFeedback(
          payload?.reason === 'AUTO_CLOSE'
            ? 'A sala foi encerrada automaticamente após o tempo limite.'
            : 'A sala foi encerrada pelo anfitrião.',
        );
      }
      if (socketReloadTimerRef.current !== null) {
        window.clearTimeout(socketReloadTimerRef.current);
      }
      socketReloadTimerRef.current = window.setTimeout(() => {
        socketReloadTimerRef.current = null;
        void loadRoom(true);
      }, 200);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleDisconnect);
    for (const ev of COOP_SOCKET_EVENTS) {
      socket.on(ev, (payload?: { autoCloseAt?: string; reason?: string }) =>
        handleEvent(ev, payload),
      );
    }

    if (socket.connected) {
      handleConnect();
    }

    return () => {
      if (socketReloadTimerRef.current !== null) {
        window.clearTimeout(socketReloadTimerRef.current);
        socketReloadTimerRef.current = null;
      }
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleDisconnect);
      for (const ev of COOP_SOCKET_EVENTS) {
        socket.off(ev);
      }
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, code, loadRoom]);

  useEffect(() => {
    if (room?.status !== 'OPEN' || !room?.autoCloseAt) {
      return;
    }
    setNowMs(Date.now());
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [room?.status, room?.autoCloseAt]);

  const autoCloseRemainingMs = useMemo(() => {
    if (room?.status !== 'OPEN') return null;
    return computeRemainingAutoCloseMs(room?.autoCloseAt, serverClockOffsetMs, nowMs);
  }, [room?.status, room?.autoCloseAt, serverClockOffsetMs, nowMs]);

  useEffect(() => {
    if (room?.status !== 'OPEN' || autoCloseRemainingMs !== 0) {
      if (autoCloseRetryTimerRef.current !== null) {
        clearTimeout(autoCloseRetryTimerRef.current);
        autoCloseRetryTimerRef.current = null;
      }
      return;
    }

    if (!autoCloseRefreshTriggeredRef.current) {
      autoCloseRefreshTriggeredRef.current = true;
      void loadRoom(true);
      return;
    }

    if (autoCloseRetriesRef.current >= 3 || autoCloseRetryTimerRef.current !== null) {
      return;
    }

    autoCloseRetriesRef.current += 1;
    autoCloseRetryTimerRef.current = setTimeout(() => {
      autoCloseRetryTimerRef.current = null;
      void loadRoom(true);
    }, 5000);

    return () => {
      if (autoCloseRetryTimerRef.current !== null) {
        clearTimeout(autoCloseRetryTimerRef.current);
        autoCloseRetryTimerRef.current = null;
      }
    };
  }, [room?.status, autoCloseRemainingMs, loadRoom]);

  const activeParticipants = useMemo(
    () => (room?.participants ?? []).filter((p) => !p.leftAt),
    [room],
  );

  const isMember = useMemo(
    () =>
      Boolean(
        room?.myParticipantId &&
          activeParticipants.some((p) => p.id === room.myParticipantId),
      ),
    [room, activeParticipants],
  );

  const isOwner = useMemo(() => {
    if (!room) return false;
    if (user?.id && room.ownerId === user.id) return true;
    return Boolean(
      room.myParticipantId &&
        room.participants.some((p) => p.id === room.myParticipantId && p.isOwner),
    );
  }, [room, user]);

  const activeRound = room?.activeRound ?? null;
  const displayRound = activeRound ?? room?.recentRounds?.[0] ?? null;

  const nextDeckItem = useMemo(() => {
    if (!activeRound || activeRound.status !== 'ACTIVE') return null;
    const deck = activeRound.deck ?? [];
    // Preserve server's per-participant deterministic deck ordering (RF154)
    return deck[0] ?? null;
  }, [activeRound]);

  const chosenMatch = useMemo(() => {
    if (!displayRound?.chosenContentId) return null;
    const matchEntry = displayRound.matches.find(
      (m) => m.contentId === displayRound.chosenContentId,
    );
    if (matchEntry) return matchEntry;
    if (displayRound.chosenContent) {
      return {
        contentId: displayRound.chosenContentId,
        likeCount: displayRound.requiredVotes,
        matchedAt: displayRound.chosenAt ?? displayRound.endedAt ?? displayRound.startedAt,
        content: displayRound.chosenContent,
      };
    }
    const deckEntry = (displayRound.deck ?? []).find(
      (d) => d.content.id === displayRound.chosenContentId,
    );
    return deckEntry
      ? {
          contentId: deckEntry.content.id,
          likeCount: deckEntry.likeCount ?? displayRound.requiredVotes,
          matchedAt: deckEntry.matchedAt ?? displayRound.startedAt,
          content: deckEntry.content,
        }
      : null;
  }, [displayRound]);

  const handleVote = useCallback(
    async (liked: boolean) => {
      if (!room || !activeRound || !nextDeckItem || votingContentId !== null) return;
      const contentId = nextDeckItem.content.id;
      setVotingContentId(contentId);
      setError(null);
      try {
        const res = await voteCoopRound(room.code, activeRound.id, { contentId, liked });
        if (res.matchCreated) {
          setFeedback(`Deu match em "${nextDeckItem.content.title}"!`);
        }
        await loadRoom(true);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Não foi possível registrar seu voto.');
      } finally {
        setVotingContentId(null);
      }
    },
    [room, activeRound, nextDeckItem, votingContentId, loadRoom],
  );

  const handleSkip = useCallback(async () => {
    if (!room || !activeRound || !nextDeckItem || votingContentId !== null) return;
    const contentId = nextDeckItem.content.id;
    setVotingContentId(contentId);
    setError(null);
    try {
      const res = await skipCoopRound(room.code, activeRound.id, { contentId });
      setFeedback(
        res.replacement
          ? 'Título pulado. Novo título adicionado ao baralho compartilhado!'
          : 'Título pulado.',
      );
      await loadRoom(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível pular este título.');
    } finally {
      setVotingContentId(null);
    }
  }, [room, activeRound, nextDeckItem, votingContentId, loadRoom]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (confirmModal !== null) return;
      if (!nextDeckItem || room?.status !== 'OPEN' || activeRound?.status !== 'ACTIVE') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        void handleVote(true);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        void handleVote(false);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        void handleSkip();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmModal, nextDeckItem, room?.status, activeRound?.status, handleVote, handleSkip]);

  async function handleJoinCurrentRoom(event: React.FormEvent) {
    event.preventDefault();
    setJoining(true);
    setError(null);
    try {
      const updated = (await joinCoopRoom({
        code,
        alias: joinAlias.trim() || undefined,
      })) as CoopRoomDetailWithAutoClose;
      applyRoomSnapshot(updated);
      socketRef.current?.emit('join_room', { code });
      setFeedback('Você entrou na sala!');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar na sala.');
    } finally {
      setJoining(false);
    }
  }

  async function handleStartRound(event: React.FormEvent) {
    event.preventDefault();
    if (!room) return;
    setStartingRound(true);
    setError(null);
    setFeedback(null);
    try {
      const parsedTarget = Number(targetMatches);
      const parsedYearFrom = Number(yearFrom);
      const parsedYearTo = Number(yearTo);
      const parsedLimit = Number(deckLimit);

      if (!Number.isInteger(parsedTarget) || parsedTarget < 1 || parsedTarget > 10) {
        setError('A meta de matches deve estar entre 1 e 10.');
        setStartingRound(false);
        return;
      }
      if (!Number.isInteger(parsedLimit) || parsedLimit < 5 || parsedLimit > 50) {
        setError('O tamanho do deck deve estar entre 5 e 50 títulos.');
        setStartingRound(false);
        return;
      }
      if (
        yearFrom &&
        yearTo &&
        Number.isInteger(parsedYearFrom) &&
        Number.isInteger(parsedYearTo) &&
        parsedYearFrom > parsedYearTo
      ) {
        setError('O ano inicial não pode ser maior que o ano final.');
        setStartingRound(false);
        return;
      }

      const updated = (await startCoopRound(room.code, {
        targetMatches: Number.isInteger(parsedTarget) && parsedTarget > 0 ? parsedTarget : 3,
        filters: {
          type: filterType,
          ...(selectedGenreIds.length > 0 ? { genreIds: selectedGenreIds } : {}),
          ...(yearFrom && Number.isInteger(parsedYearFrom) ? { yearFrom: parsedYearFrom } : {}),
          ...(yearTo && Number.isInteger(parsedYearTo) ? { yearTo: parsedYearTo } : {}),
          ...(maxBrAge !== '' ? { maxBrAge: Number(maxBrAge) } : {}),
          ...(excludeWatched ? { excludeWatched: true } : {}),
          ...(Number.isInteger(parsedLimit) && parsedLimit > 0 ? { limit: parsedLimit } : {}),
        },
      })) as CoopRoomDetailWithAutoClose;
      applyRoomSnapshot(updated);
      setFeedback(`Rodada #${updated.activeRound?.number ?? ''} iniciada!`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível iniciar a rodada.');
    } finally {
      setStartingRound(false);
    }
  }

  function handleEndRound() {
    if (!room || !activeRound) return;
    setConfirmModal({ kind: 'end-round' });
  }

  async function executeEndRound() {
    if (!room || !activeRound) return;
    setConfirmModal(null);
    setBusyAction('end-round');
    setError(null);
    try {
      await endCoopRound(room.code, activeRound.id);
      await loadRoom(true);
      setFeedback('Rodada finalizada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível encerrar a rodada.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleChoose(method: CoopChoiceMethod, contentId?: number) {
    if (!room || !displayRound) return;
    setBusyAction(`choose-${method}-${contentId ?? 'rnd'}`);
    setError(null);
    try {
      await chooseCoopRound(room.code, displayRound.id, { method, contentId });
      await loadRoom(true);
      setFeedback(
        method === 'RANDOM'
          ? 'Título sorteado entre os matches da rodada!'
          : 'Título selecionado manualmente!',
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível definir a escolha.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleKick(participantId: string) {
    if (!room) return;
    setConfirmModal({ kind: 'kick', participantId });
  }

  async function executeKick(participantId: string) {
    if (!room) return;
    setConfirmModal(null);
    setBusyAction(`kick-${participantId}`);
    setError(null);
    try {
      await kickCoopParticipant(room.code, participantId);
      await loadRoom(true);
      setFeedback('Participante removido da sala.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível remover participante.');
    } finally {
      setBusyAction(null);
    }
  }

  function handleTransferOwner(participantId: string) {
    if (!room) return;
    setConfirmModal({ kind: 'transfer', participantId });
  }

  async function executeTransferOwner(participantId: string) {
    if (!room) return;
    setConfirmModal(null);
    setBusyAction(`transfer-${participantId}`);
    setError(null);
    try {
      await transferCoopOwner(room.code, participantId);
      await loadRoom(true);
      setFeedback('Liderança da sala transferida.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível transferir liderança.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleLeaveRoom() {
    if (!room) return;
    setBusyAction('leave');
    setError(null);
    try {
      await leaveCoopRoom(room.code);
      router.push('/coop');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível sair da sala.');
      setBusyAction(null);
    }
  }

  function handleCloseRoom() {
    if (!room) return;
    setConfirmModal({ kind: 'close-room' });
  }

  async function executeCloseRoom() {
    if (!room) return;
    setConfirmModal(null);
    setBusyAction('close');
    setError(null);
    try {
      await closeCoopRoom(room.code);
      await loadRoom(true);
      setFeedback('Sala encerrada.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível encerrar a sala.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyInvite(mode: 'code' | 'url') {
    const text =
      mode === 'code'
        ? code
        : typeof window !== 'undefined'
          ? window.location.href
          : `/coop/${code}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setFeedback(
          mode === 'code'
            ? `Código ${code} copiado!`
            : 'Link da sala copiado para a área de transferência!',
        );
      }
    } catch {
      setFeedback(`Código da sala: ${code}`);
    }
  }

  function toggleGenre(id: number) {
    setSelectedGenreIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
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
        <h1 className="text-2xl font-bold text-[var(--text)]">Entre para participar da sala {code}</h1>
        <p className="text-sm text-[var(--text-muted)]">
          Faça login ou crie sua conta para votar em tempo real com seus amigos.
        </p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">
          <Link
            href="/login"
            className="rounded-[6px] bg-[var(--primary)] px-5 py-2.5 text-sm font-semibold text-[var(--primary-foreground)]"
          >
            Entrar
          </Link>
          <Link
            href="/cadastro"
            className="rounded-[6px] border border-[var(--border)] bg-[var(--bg-muted)] px-5 py-2.5 text-sm font-medium text-[var(--text)]"
          >
            Criar conta
          </Link>
        </div>
      </Card>
    );
  }

  if (loading && !room) {
    return (
      <Card className="py-12 text-center text-sm text-[var(--text-muted)]">
        Conectando à sala {code}...
      </Card>
    );
  }

  if (error && !room) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <AlertBanner variant="error" message={error} />
        <Link href="/coop" className="inline-block text-sm text-[var(--primary)] hover:underline">
          ← Voltar para o lobby do Claquet Match
        </Link>
      </div>
    );
  }

  if (!room) return null;

  return (
    <div className="space-y-6">
      {/* Room Header */}
      <Card className="space-y-4 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/coop" className="text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
                ← Claquet Match
              </Link>
              <Badge
                className={
                  room.status === 'OPEN'
                    ? 'border-emerald-500/40 text-emerald-400'
                    : 'border-[var(--danger-text)]/35 text-[var(--danger-text)]'
                }
              >
                {room.status === 'OPEN' ? 'Sala aberta' : 'Sala encerrada'}
              </Badge>
              <Badge
                className={
                  socketStatus === 'connected'
                    ? 'border-emerald-500/40 text-emerald-400'
                    : 'border-amber-500/40 text-amber-400'
                }
              >
                {socketStatus === 'connected' ? (
                  <Wifi className="mr-1 h-3 w-3" aria-hidden="true" />
                ) : (
                  <WifiOff className="mr-1 h-3 w-3" aria-hidden="true" />
                )}
                {socketStatus === 'connected'
                  ? 'Tempo real conectado'
                  : socketStatus === 'connecting'
                    ? 'Conectando tempo real...'
                    : 'Sincronização manual'}
              </Badge>
              {autoCloseRemainingMs !== null ? (
                <Badge
                  data-testid="coop-auto-close-timer"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-300"
                >
                  <Clock className="mr-1 h-3 w-3" aria-hidden="true" />
                  Encerra em {formatCountdownMmSs(autoCloseRemainingMs)}
                </Badge>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-bold tracking-wider text-[var(--gold)] sm:text-3xl">
                {room.code}
              </h1>
              <Button
                variant="secondary"
                onClick={() => void handleCopyInvite('code')}
                className="px-3 py-1.5 text-xs touch-manipulation"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar código
              </Button>
              <Button
                variant="secondary"
                onClick={() => void handleCopyInvite('url')}
                className="px-3 py-1.5 text-xs touch-manipulation"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                Copiar convite
              </Button>
            </div>

            {room.inviteExpiresAt ? (
              <p className="text-xs text-[var(--text-muted)]">
                Convite válido até {new Date(room.inviteExpiresAt).toLocaleString('pt-BR')}
              </p>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              onClick={() => void loadRoom(true)}
              className="px-3 py-1.5 text-xs touch-manipulation"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Atualizar
            </Button>

            {isMember && room.status === 'OPEN' ? (
              <Button
                variant="secondary"
                disabled={busyAction !== null}
                onClick={() => setConfirmModal({ kind: 'leave-room' })}
                className="px-3 py-1.5 text-xs touch-manipulation"
              >
                <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Sair da sala
              </Button>
            ) : null}

            {isOwner && room.status === 'OPEN' ? (
              <Button
                variant="ghost"
                disabled={busyAction !== null}
                onClick={() => void handleCloseRoom()}
                className="border border-[var(--danger-text)]/35 bg-[var(--danger-bg)] px-3 py-1.5 text-xs text-[var(--danger-text)] touch-manipulation"
              >
                <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                Encerrar sala
              </Button>
            ) : null}
          </div>
        </div>
      </Card>

      {error ? <AlertBanner variant="error" message={error} /> : null}
      {feedback ? <AlertBanner variant="success" message={feedback} /> : null}

      {/* Join card if user arrived via link and is not yet active member */}
      {!isMember && room.status === 'OPEN' ? (
        <Card className="space-y-4 border-[var(--primary)]/40">
          <h2 className="text-lg font-bold text-[var(--text)]">Entrar nesta sala do Claquet Match</h2>
          <form onSubmit={(e) => void handleJoinCurrentRoom(e)} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1">
              <Input
                label="Seu apelido na sala (opcional)"
                value={joinAlias}
                onChange={(e) => setJoinAlias(e.target.value)}
                placeholder="Ex.: Cinéfilo"
              />
            </div>
            <Button type="submit" disabled={joining}>
              <DoorOpen className="h-4 w-4" aria-hidden="true" />
              {joining ? 'Entrando...' : 'Entrar na sala'}
            </Button>
          </form>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left column: Participants + Past Rounds */}
        <div className="space-y-6 lg:col-span-4">
          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-bold text-[var(--text)]">
                <Users className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                Participantes ({activeParticipants.length})
              </h2>
            </div>

            {activeParticipants.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">Nenhum participante ativo.</p>
            ) : (
              <ul className="space-y-2.5">
                {activeParticipants.map((p) => {
                  const label = p.alias || p.displayName || `Participante`;
                  const isMe = p.id === room.myParticipantId;
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-semibold text-[var(--text)]">
                            {label}
                          </span>
                          {p.isOwner ? (
                            <Badge className="border-amber-500/40 text-amber-400">
                              <Crown className="mr-1 h-3 w-3" aria-hidden="true" />
                              Anfitrião
                            </Badge>
                          ) : null}
                          {isMe ? <Badge>Você</Badge> : null}
                        </div>
                        {p.alias && p.displayName && p.alias !== p.displayName ? (
                          <p className="truncate text-[11px] text-[var(--text-muted)]">
                            {p.displayName}
                          </p>
                        ) : null}
                      </div>

                      {isOwner && !isMe && room.status === 'OPEN' ? (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            title="Transferir anfitrião"
                            aria-label={`Transferir liderança para ${label}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleTransferOwner(p.id)}
                            className="touch-manipulation rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-muted)] hover:border-[var(--primary)]/60 hover:text-[var(--primary)]"
                          >
                            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            title="Remover participante"
                            aria-label={`Remover ${label}`}
                            disabled={busyAction !== null}
                            onClick={() => void handleKick(p.id)}
                            className="touch-manipulation rounded-lg border border-[var(--border)] p-1.5 text-[var(--text-muted)] hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)]"
                          >
                            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>

          {room.recentRounds.length > 0 ? (
            <Card className="space-y-3">
              <h2 className="text-base font-bold text-[var(--text)]">Rodadas anteriores</h2>
              <ul className="space-y-2">
                {room.recentRounds.map((r) => (
                  <li
                    key={r.id}
                    className="rounded-[6px] border border-[var(--border)] bg-[var(--bg)] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--text)]">Rodada #{r.number}</span>
                      <Badge>{r.matchCount} matches</Badge>
                    </div>
                    {r.endReason ? (
                      <p className="mt-1 text-[var(--text-muted)]">
                        {END_REASON_LABELS[r.endReason] ?? r.endReason}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>

        {/* Right column: Active or Latest Finished Round + Start Round + Matches + Choice */}
        <div className="space-y-6 lg:col-span-8">
          {/* Active or Latest Finished Round Display */}
          {displayRound ? (
            <Card className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-[var(--text)]">
                      Rodada #{displayRound.number}
                    </h2>
                    <Badge
                      className={
                        displayRound.status === 'ACTIVE'
                          ? 'border-emerald-500/40 text-emerald-400'
                          : 'border-[var(--primary)]/40 text-[var(--primary)]'
                      }
                    >
                      {displayRound.status === 'ACTIVE' ? 'Em andamento' : 'Finalizada'}
                    </Badge>
                    {displayRound.endReason ? (
                      <Badge>
                        {END_REASON_LABELS[displayRound.endReason] ?? displayRound.endReason}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Quórum para match:{' '}
                    <strong className="text-[var(--text)]">
                      {displayRound.requiredVotes}/{displayRound.participantCount} curtidas
                    </strong>{' '}
                    • Matches:{' '}
                    <strong className="text-[var(--primary)]">
                      {displayRound.matchCount}/{displayRound.targetMatches}
                    </strong>
                  </p>
                </div>

                {isOwner && displayRound.status === 'ACTIVE' && room.status === 'OPEN' ? (
                  <Button
                    variant="secondary"
                    disabled={busyAction !== null}
                    onClick={() => void handleEndRound()}
                    className="px-3 py-1.5 text-xs touch-manipulation"
                  >
                    <StopCircle className="h-3.5 w-3.5 text-[var(--danger-text)]" aria-hidden="true" />
                    Encerrar rodada
                  </Button>
                ) : null}
              </div>

              {/* Swipe Deck when ACTIVE */}
              {displayRound.status === 'ACTIVE' && room.status === 'OPEN' ? (
                nextDeckItem ? (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                      <span>
                        Seus votos:{' '}
                        <strong className="text-[var(--text)]">
                          {displayRound.myVotesCount ?? 0}
                        </strong>{' '}
                        / {(displayRound.myVotesCount ?? 0) + (displayRound.deck?.length ?? 0)}
                      </span>
                      <span>
                        Necessário para match:{' '}
                        <strong className="text-[var(--text)]">
                          {displayRound.requiredVotes}/{displayRound.participantCount} curtida(s)
                        </strong>
                      </span>
                      <span>Escolhas privadas até encerrar a rodada</span>
                    </div>

                    <div
                      aria-live="polite"
                      className="overflow-hidden rounded-[8px] border border-[var(--border)] bg-[var(--bg-muted)] sm:flex"
                    >
                      <img
                        src={getTmdbPosterUrl(nextDeckItem.content.posterPath, 'w500')}
                        alt={`Pôster de ${nextDeckItem.content.title}`}
                        decoding="async"
                        className="h-72 w-full shrink-0 object-cover sm:h-auto sm:w-56"
                      />
                      <div className="flex flex-1 flex-col justify-between space-y-4 p-6">
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge>{nextDeckItem.content.type === 'MOVIE' ? 'Filme' : 'Série'}</Badge>
                            <BrAgeBadge age={nextDeckItem.content.effectiveBrAge} />
                            {nextDeckItem.content.tmdbRating !== null ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--gold)]">
                                <Star className="h-3.5 w-3.5 fill-[var(--gold)] text-[var(--gold)]" aria-hidden="true" />
                                {nextDeckItem.content.tmdbRating.toFixed(1)}
                              </span>
                            ) : null}
                            {typeof nextDeckItem.likeCount === 'number' ? (
                              <Badge className="border-[var(--gold)]/35 bg-[var(--gold-tint)] text-[var(--gold)]">
                                {nextDeckItem.likeCount}/{displayRound.requiredVotes} curtidas
                              </Badge>
                            ) : null}
                          </div>

                          <h3 className="font-display text-[32px] font-medium leading-[1.1] text-[var(--text)]">
                            {nextDeckItem.content.title}
                          </h3>

                          <div className="flex flex-wrap gap-3 text-xs text-[var(--text-muted)]">
                            {nextDeckItem.content.releaseYear ? (
                              <span>{nextDeckItem.content.releaseYear}</span>
                            ) : null}
                            {nextDeckItem.content.runtimeMinutes ? (
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                {nextDeckItem.content.runtimeMinutes} min
                              </span>
                            ) : null}
                          </div>

                          {nextDeckItem.content.genres?.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {nextDeckItem.content.genres.slice(0, 4).map((g) => (
                                <Badge key={g.id}>{g.name}</Badge>
                              ))}
                            </div>
                          ) : null}

                          {nextDeckItem.content.overview ? (
                            <p className="line-clamp-4 text-sm leading-relaxed text-[var(--text-muted)]">
                              {nextDeckItem.content.overview}
                            </p>
                          ) : null}
                        </div>

                        <div className="space-y-2 pt-2">
                          <div className="flex flex-wrap gap-2.5">
                            <Button
                              variant="secondary"
                              disabled={votingContentId !== null}
                              onClick={() => void handleVote(false)}
                              className="flex-1 touch-manipulation border-[var(--danger-text)]/40 hover:bg-[var(--danger-bg)]"
                            >
                              <ThumbsDown className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
                              Não gostei (←)
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={votingContentId !== null}
                              onClick={() => void handleSkip()}
                              className="flex-1 touch-manipulation border-amber-500/40 hover:bg-amber-500/10"
                            >
                              <SkipForward className="h-4 w-4 text-amber-400" aria-hidden="true" />
                              Pular (↓)
                            </Button>
                            <Button
                              disabled={votingContentId !== null}
                              onClick={() => void handleVote(true)}
                              className="flex-1 touch-manipulation"
                            >
                              <ThumbsUp className="h-4 w-4" aria-hidden="true" />
                              Curtir (→)
                            </Button>
                          </div>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            <strong>Não gostei</strong> vota contra mantendo o baralho atual;{' '}
                            <strong>Pular</strong> oculta para você e busca reposição no baralho compartilhado.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-[8px] border border-dashed border-[var(--border)] bg-[var(--bg)] p-6 text-center text-sm text-[var(--text-muted)]">
                    Você já votou em todos os títulos desta rodada (
                    {displayRound.myVotesCount ?? 0}/
                    {(displayRound.myVotesCount ?? 0) + (displayRound.deck?.length ?? 0)}).
                    Aguardando os demais participantes ou novos matches!
                  </div>
                )
              ) : null}

              {/* Chosen Title Banner when FINISHED and chosenContentId is present */}
              {displayRound.status === 'FINISHED' && displayRound.chosenContentId ? (
                <div className="rounded-[8px] border border-[var(--gold)]/45 bg-[var(--bg-muted)] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gold)]">
                      <Award className="h-4 w-4" aria-hidden="true" />
                      Título escolhido para assistir!
                    </p>
                    <Badge className="border-[var(--gold)]/35 text-[var(--gold)]">
                      {displayRound.chosenMethod === 'RANDOM' ? 'Sorteio aleatório' : 'Escolha manual'}
                    </Badge>
                  </div>

                  {chosenMatch ? (
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <img
                          src={getTmdbPosterUrl(chosenMatch.content.posterPath, 'w342')}
                          alt={`Pôster de ${chosenMatch.content.title}`}
                          loading="lazy"
                          decoding="async"
                          className="h-24 w-16 rounded-[5px] border border-[var(--border)] object-cover"
                        />
                        <div>
                          <h3 className="font-display text-[28px] font-medium leading-tight text-[var(--text)]">
                            {chosenMatch.content.title}
                          </h3>
                          <p className="text-xs text-[var(--text-muted)]">
                            {chosenMatch.content.releaseYear ?? ''} · {chosenMatch.likeCount} curtida(s)
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/stream/${chosenMatch.content.id}`}
                          className="touch-manipulation rounded-[6px] bg-[var(--primary)] px-4 py-2 text-[12px] font-bold text-[var(--primary-foreground)] hover:bg-[var(--primary-hover)]"
                        >
                          Assistir agora
                        </Link>
                        <button
                          type="button"
                          disabled={startingCineParty}
                          onClick={async () => {
                            setStartingCineParty(true);
                            try {
                              const session = await createCinePartySession({
                                contentId: chosenMatch.content.id,
                              });
                              router.push(
                                `/stream/${chosenMatch.content.id}?cineparty=${encodeURIComponent(session.code)}`,
                              );
                            } catch (err) {
                              setError(
                                err instanceof Error
                                  ? err.message
                                  : 'Não foi possível iniciar o CineParty.',
                              );
                            } finally {
                              setStartingCineParty(false);
                            }
                          }}
                          className="touch-manipulation rounded-[6px] border border-[var(--gold)]/60 bg-[var(--bg)] px-4 py-2 text-[12px] font-bold text-[var(--gold)] hover:bg-[var(--bg-elevated)] disabled:opacity-60"
                        >
                          {startingCineParty ? 'Criando CineParty...' : 'Assistir Juntos (CineParty)'}
                        </button>
                        <Link
                          href={`/conteudo/${chosenMatch.content.id}`}
                          className="touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-4 py-2 text-[12px] font-bold text-[var(--text)] hover:border-[var(--primary)]/50"
                        >
                          Abrir detalhes
                        </Link>
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Matches Gallery */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display flex items-center gap-2 text-[24px] font-medium text-[var(--text)]">
                    <Heart className="h-4 w-4 text-[var(--gold)]" aria-hidden="true" />
                    Matches da rodada ({displayRound.matches.length})
                  </h3>

                  {displayRound.status === 'FINISHED' &&
                  !displayRound.chosenContentId &&
                  displayRound.matches.length > 0 &&
                  isOwner ? (
                    <Button
                      disabled={busyAction !== null}
                      onClick={() => void handleChoose('RANDOM')}
                      className="px-3 py-1.5 text-xs touch-manipulation"
                    >
                      <Dices className="h-3.5 w-3.5" aria-hidden="true" />
                      Sortear entre os matches
                    </Button>
                  ) : null}
                </div>

                {displayRound.matches.length === 0 ? (
                  <p className="rounded-[6px] border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">
                    Ainda não há matches nesta rodada.
                  </p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {displayRound.matches.map((match) => {
                      const isChosen = displayRound.chosenContentId === match.contentId;
                      return (
                        <div
                          key={match.contentId}
                          className={`flex gap-3 rounded-[8px] border p-3 ${
                            isChosen
                              ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                              : 'border-[var(--border)] bg-[var(--bg)]'
                          }`}
                        >
                          <img
                            src={getTmdbPosterUrl(match.content.posterPath, 'w342')}
                            alt={`Pôster de ${match.content.title}`}
                            loading="lazy"
                            decoding="async"
                            className="h-24 w-16 shrink-0 rounded-[6px] object-cover"
                          />
                          <div className="flex min-w-0 flex-1 flex-col justify-between">
                            <div>
                              <Link
                                href={`/conteudo/${match.content.id}`}
                                className="line-clamp-1 text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                              >
                                {match.content.title}
                              </Link>
                              <p className="text-xs text-[var(--text-muted)]">
                                {match.likeCount}/{displayRound.participantCount} curtida(s) (mín.{' '}
                                {displayRound.requiredVotes}) • {match.content.releaseYear ?? ''}
                              </p>
                            </div>

                            {displayRound.status === 'FINISHED' &&
                            !displayRound.chosenContentId &&
                            isOwner ? (
                              <Button
                                variant="secondary"
                                disabled={busyAction !== null}
                                onClick={() => void handleChoose('MANUAL', match.contentId)}
                                className="mt-2 px-2.5 py-1 text-xs touch-manipulation"
                              >
                                <Check className="h-3 w-3" aria-hidden="true" />
                                Escolher este
                              </Button>
                            ) : isChosen ? (
                              <Badge className="mt-2 w-fit border-[var(--primary)]/40 text-[var(--primary)]">
                                Escolhido
                              </Badge>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </Card>
          ) : null}

          {/* Start New Round Form (when room OPEN and no ACTIVE round) */}
          {room.status === 'OPEN' && (!activeRound || activeRound.status === 'FINISHED') ? (
            <Card className="space-y-4">
              <div className="space-y-1">
                <h2 className="flex items-center gap-2 text-lg font-bold text-[var(--text)]">
                  <Sparkles className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  {activeRound ? 'Iniciar nova rodada' : 'Configurar primeira rodada'}
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  {isOwner
                    ? 'Defina a meta de matches e os filtros do baralho para o grupo votar.'
                    : 'Aguardando o anfitrião configurar e iniciar a próxima rodada.'}
                </p>
              </div>

              {isOwner ? (
                <form onSubmit={(e) => void handleStartRound(e)} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      label="Meta de matches"
                      name="targetMatches"
                      type="number"
                      min={1}
                      max={10}
                      value={targetMatches}
                      onChange={(e) => setTargetMatches(e.target.value)}
                    />
                    <div className="space-y-1.5">
                      <label htmlFor="coop-type" className="block text-sm font-medium text-[var(--text)]">
                        Tipo
                      </label>
                      <select
                        id="coop-type"
                        value={filterType}
                        onChange={(e) => setFilterType(e.target.value as 'ALL' | 'MOVIE' | 'SERIES')}
                        className="w-full touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                      >
                        <option value="ALL">Filmes e Séries</option>
                        <option value="MOVIE">Somente Filmes</option>
                        <option value="SERIES">Somente Séries</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="coop-age" className="block text-sm font-medium text-[var(--text)]">
                        Classificação máxima BR
                      </label>
                      <select
                        id="coop-age"
                        value={maxBrAge}
                        onChange={(e) => setMaxBrAge(e.target.value)}
                        className="w-full touch-manipulation rounded-[6px] border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--text)]"
                      >
                        <option value="">Sem limite</option>
                        {BR_AGE_SCALE.map((age) => (
                          <option key={age} value={String(age)}>
                            {formatBrAgeLabel(age)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-3">
                    <Input
                      label="Ano inicial"
                      name="yearFrom"
                      type="number"
                      min={1900}
                      max={2100}
                      value={yearFrom}
                      onChange={(e) => setYearFrom(e.target.value)}
                      placeholder="Ex.: 2010"
                    />
                    <Input
                      label="Ano final"
                      name="yearTo"
                      type="number"
                      min={1900}
                      max={2100}
                      value={yearTo}
                      onChange={(e) => setYearTo(e.target.value)}
                      placeholder="Ex.: 2026"
                    />
                    <Input
                      label="Tamanho do baralho"
                      name="limit"
                      type="number"
                      min={5}
                      max={50}
                      value={deckLimit}
                      onChange={(e) => setDeckLimit(e.target.value)}
                    />
                  </div>

                  {genres.length > 0 ? (
                    <div className="space-y-2">
                      <span className="block text-xs font-medium text-[var(--text)]">
                        Gêneros (opcional)
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {genres.map((g) => {
                          const selected = selectedGenreIds.includes(g.id);
                          return (
                            <button
                              key={g.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => toggleGenre(g.id)}
                              className={`touch-manipulation rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                                selected
                                  ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-muted)] hover:text-[var(--text)]'
                              }`}
                            >
                              {g.name}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}

                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text)]">
                    <input
                      type="checkbox"
                      checked={excludeWatched}
                      onChange={(e) => setExcludeWatched(e.target.checked)}
                      className="h-4 w-4 rounded border-[var(--border)] accent-[var(--primary)]"
                    />
                    Ocultar títulos já assistidos pelos participantes
                  </label>

                  <Button type="submit" disabled={startingRound} className="touch-manipulation">
                    <Play className="h-4 w-4" aria-hidden="true" />
                    {startingRound ? 'Iniciando rodada...' : 'Iniciar rodada'}
                  </Button>
                </form>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>

      <Modal
        open={confirmModal !== null}
        onClose={() => setConfirmModal(null)}
        title={
          confirmModal?.kind === 'end-round'
            ? 'Encerrar rodada'
            : confirmModal?.kind === 'kick'
              ? 'Remover participante'
              : confirmModal?.kind === 'transfer'
                ? 'Transferir liderança'
                : confirmModal?.kind === 'leave-room'
                  ? 'Sair da sala'
                  : 'Encerrar sala'
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-[var(--text-muted)]">
            {confirmModal?.kind === 'end-round'
              ? 'Deseja encerrar a rodada atual do Claquet Match?'
              : confirmModal?.kind === 'kick'
                ? 'Remover este participante da sala?'
                : confirmModal?.kind === 'transfer'
                  ? 'Transferir a liderança da sala para este participante?'
                  : confirmModal?.kind === 'leave-room'
                    ? 'Deseja sair desta sala ativa do Claquet Match?'
                    : 'Encerrar esta sala permanentemente para todos os participantes?'}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setConfirmModal(null)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={busyAction !== null}
              className="bg-red-600 text-white hover:bg-red-700"
              onClick={() => {
                if (!confirmModal) return;
                const action = confirmModal;
                setConfirmModal(null);
                if (action.kind === 'end-round') void executeEndRound();
                else if (action.kind === 'kick') void executeKick(action.participantId);
                else if (action.kind === 'transfer') void executeTransferOwner(action.participantId);
                else if (action.kind === 'leave-room') void handleLeaveRoom();
                else void executeCloseRoom();
              }}
            >
              Confirmar
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
