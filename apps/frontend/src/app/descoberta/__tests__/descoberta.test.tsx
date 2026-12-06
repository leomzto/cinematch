import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import DescobertaPage from '../page';

const getDiscoveryMock = vi.fn();
const getGenresMock = vi.fn();
const swipeDiscoveryMock = vi.fn();
const undoDiscoveryMock = vi.fn();
const updateLibraryItemMock = vi.fn();
const createBlockMock = vi.fn();
const updateSettingsMock = vi.fn();
const setSettingsStateMock = vi.fn();

const mockSettings = {
  smartEnabled: true,
  learningEnabled: true,
  personalizationLevel: 'MEDIUM' as const,
  boldness: 'MEDIUM' as const,
  moviePopularity: 'BALANCED' as const,
  seriesPopularity: 'BALANCED' as const,
  eraPreference: 'BALANCED' as const,
  promptRatingAfterWatched: true,
  maxCertificationMovie: 14,
  maxCertificationSeries: null,
};

let mockIsAuthenticated = true;

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: mockIsAuthenticated,
    isLoading: false,
    settings: mockIsAuthenticated ? mockSettings : null,
    setSettingsState: (...args: unknown[]) => setSettingsStateMock(...args),
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getDiscovery: (...args: unknown[]) => getDiscoveryMock(...args),
    getGenres: (...args: unknown[]) => getGenresMock(...args),
    swipeDiscovery: (...args: unknown[]) => swipeDiscoveryMock(...args),
    undoDiscovery: (...args: unknown[]) => undoDiscoveryMock(...args),
    updateLibraryItem: (...args: unknown[]) => updateLibraryItemMock(...args),
    createBlock: (...args: unknown[]) => createBlockMock(...args),
    updateSettings: (...args: unknown[]) => updateSettingsMock(...args),
  };
});

const SAMPLE_MOVIE = {
  id: 101,
  type: 'MOVIE' as const,
  tmdbId: 550,
  title: 'Clube da Luta',
  originalTitle: 'Fight Club',
  overview: 'Um homem insone forma um clube clandestino.',
  releaseYear: 1999,
  releaseDate: '1999-10-15',
  status: 'RELEASED',
  runtimeMinutes: 139,
  posterPath: '/p1.jpg',
  backdropPath: null,
  tmdbRating: 8.4,
  tmdbVoteCount: 28000,
  imdbRating: 8.8,
  effectiveBrAge: 18,
  genres: [{ id: 18, name: 'Drama' }],
  compatibilityPercent: 89,
};

const SECOND_MOVIE = {
  ...SAMPLE_MOVIE,
  id: 102,
  tmdbId: 27205,
  title: 'A Origem',
  originalTitle: 'Inception',
  releaseYear: 2010,
  effectiveBrAge: 14,
  compatibilityPercent: 92,
};

describe('DescobertaPage', () => {
  beforeEach(() => {
    window.localStorage.removeItem('cinematch:discovery-swipe-enabled');
    mockIsAuthenticated = true;
    getDiscoveryMock.mockReset();
    getGenresMock.mockReset();
    swipeDiscoveryMock.mockReset();
    undoDiscoveryMock.mockReset();
    updateLibraryItemMock.mockReset();
    createBlockMock.mockReset();
    updateSettingsMock.mockReset();
    setSettingsStateMock.mockReset();

    getGenresMock.mockResolvedValue([{ id: 18, name: 'Drama' }]);
    updateSettingsMock.mockImplementation(async (patch: Record<string, unknown>) => ({
      ...mockSettings,
      ...patch,
    }));
    getDiscoveryMock.mockResolvedValue({
      items: [SAMPLE_MOVIE, SECOND_MOVIE],
      canUndo: false,
    });
  });

  it('exibe cartão com rótulo explícito de compatibilidade estimada (D2/T4) e permite swipe com modal RF015 e Desfazer', async () => {
    swipeDiscoveryMock.mockResolvedValue({
      swipeId: 's1',
      action: 'WATCHED_LIKED',
      contentId: 101,
      canUndo: true,
    });
    updateLibraryItemMock.mockResolvedValue({});
    undoDiscoveryMock.mockResolvedValue({
      undone: true,
      item: SAMPLE_MOVIE,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
    expect(screen.getByText(/Compatibilidade estimada:/i)).toBeInTheDocument();
    expect(screen.getByText(/89% a sua cara/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Assistiu e gostou/i }));

    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenCalledWith({
        contentId: 101,
        action: 'WATCHED_LIKED',
      });
    });

    // Modal RF015 aparece porque promptRatingAfterWatched = true
    expect(await screen.findByRole('dialog')).toHaveTextContent('Avaliar título assistido?');
    const modalDialog = screen.getByRole('dialog');
    fireEvent.click(within(modalDialog).getByRole('button', { name: '4 baldes' }));
    fireEvent.click(within(modalDialog).getByRole('button', { name: 'Salvar nota' }));

    await waitFor(() => {
      expect(updateLibraryItemMock).toHaveBeenCalledWith(101, { rating: 4 });
    });

    // Agora A Origem está no topo; Desfazer restaura Clube da Luta
    expect(screen.getByText('A Origem')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Desfazer/i }));

    await waitFor(() => {
      expect(undoDiscoveryMock).toHaveBeenCalled();
      expect(screen.getByText('Clube da Luta')).toBeInTheDocument();
    });

    // Atalhos: ← = Assistiu e gostou, → = Assistiu e não gostou
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenLastCalledWith({
        contentId: 101,
        action: 'WATCHED_DISLIKED',
      });
    });
  });

  it('exibe estado vazio com sugestões de relaxamento de filtros (RF014)', async () => {
    getDiscoveryMock.mockResolvedValue({
      items: [],
      suggestions: ['Remova o filtro de ano para ampliar resultados.'],
    });

    render(<DescobertaPage />);

    expect(
      await screen.findByText('Nenhum título encontrado com os filtros atuais'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Remova o filtro de ano/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/i })).not.toBeInTheDocument();
  });

  it('alterna switch ON/OFF do Modo SMART com holder descritivo e aplica configuração rápida (Fast Config)', async () => {
    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();

    const smartSwitch = screen.getByRole('switch', { name: /Alternar Modo SMART/i });
    expect(smartSwitch).toHaveAttribute('aria-checked', 'true');
    expect(within(smartSwitch).getByText('ON')).toBeInTheDocument();

    // Abre painel informativo sob demanda
    fireEvent.click(screen.getByRole('button', { name: /O que faz o Modo SMART\?/i }));
    expect(screen.getByText(/ordena os títulos usando seu perfil de gosto/i)).toBeInTheDocument();

    // Desliga o Modo SMART
    fireEvent.click(smartSwitch);

    expect(smartSwitch).toHaveAttribute('aria-checked', 'false');
    expect(within(smartSwitch).getByText('OFF')).toBeInTheDocument();
    expect(
      screen.getByText(/exibe títulos variados dentro dos filtros ativos/i),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ smartEnabled: false });
      expect(getDiscoveryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ smart: false }),
      );
    });

    // Religa e abre Configuração rápida
    fireEvent.click(smartSwitch);
    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ smartEnabled: true });
    });

    const fastConfigToggle = screen.getByRole('button', { name: /Configuração rápida/i });
    fireEvent.click(fastConfigToggle);
    expect(fastConfigToggle).toHaveAttribute('aria-expanded', 'true');

    // Preset rápido "Explorar novidades"
    const presetsGroup = screen.getByRole('group', { name: /Presets rápidos do Modo SMART/i });
    fireEvent.click(within(presetsGroup).getByRole('button', { name: /Explorar novidades/i }));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({
        personalizationLevel: 'MEDIUM',
        boldness: 'HIGH',
        moviePopularity: 'OBSCURE',
        seriesPopularity: 'OBSCURE',
        learningEnabled: true,
      });
    });

    // Ajuste direto de Personalização -> Alta
    const personalizationGroup = screen.getByRole('group', { name: 'Personalização' });
    fireEvent.click(within(personalizationGroup).getByRole('button', { name: 'Alta' }));

    await waitFor(() => {
      expect(updateSettingsMock).toHaveBeenCalledWith({ personalizationLevel: 'HIGH' });
    });
  });

  it('recarrega a fila automaticamente quando restam 5 cartas ou menos e não exibe botões de importação ou recarga manual', async () => {
    const initialSix = [101, 102, 103, 104, 105, 106].map((id) => ({
      ...SAMPLE_MOVIE,
      id,
      tmdbId: 500 + id,
      title: `Filme ${id}`,
    }));
    const prefetchedMovie = {
      ...SAMPLE_MOVIE,
      id: 107,
      tmdbId: 607,
      title: 'Filme 107 Recarregado',
    };

    getDiscoveryMock
      .mockResolvedValueOnce({ items: initialSix, canUndo: false })
      .mockResolvedValueOnce({ items: [prefetchedMovie], canUndo: true });
    swipeDiscoveryMock.mockResolvedValue({
      swipeId: 's-prefetch',
      action: 'WISHLIST',
      contentId: 101,
      canUndo: true,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('Filme 101')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Importar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recarregar fila/i })).not.toBeInTheDocument();
    expect(getDiscoveryMock).toHaveBeenCalledTimes(1);

    // Faz 1 swipe -> restam 5 cartas -> dispara pré-carregamento automático em segundo plano
    fireEvent.click(screen.getByRole('button', { name: /Watchlist/i }));

    expect(await screen.findByText('Filme 102')).toBeInTheDocument();
    await waitFor(() => {
      expect(getDiscoveryMock).toHaveBeenCalledTimes(2);
    });
  });

  it('renderiza fileira interativa de 6 baldes no card, avança imediatamente e mostra classificação automática', async () => {
    swipeDiscoveryMock.mockResolvedValue({ canUndo: true });

    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
    const ratingRow = screen.getByRole('group', {
      name: 'Avaliar Clube da Luta de 1 a 6 baldes',
    });
    expect(within(ratingRow).getByRole('button', { name: '6 baldes' })).toBeInTheDocument();

    // Nota 2 (1..3) -> Assistido + Não gostou e avança imediatamente para A Origem
    fireEvent.click(within(ratingRow).getByRole('button', { name: '2 baldes' }));

    expect(screen.getByText('A Origem')).toBeInTheDocument();
    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenCalledWith({
        contentId: 101,
        action: 'WATCHED_DISLIKED',
        rating: 2,
      });
    });
    expect(
      (await screen.findAllByText(/"Clube da Luta" avaliado com 2\/6 baldes \(Assistido \+ Não gostou\)\./)).length,
    ).toBeGreaterThan(0);

    // Nota 6 (4..6) -> Assistido + Gostou
    const secondRatingRow = screen.getByRole('group', {
      name: 'Avaliar A Origem de 1 a 6 baldes',
    });
    fireEvent.click(within(secondRatingRow).getByRole('button', { name: '6 baldes' }));

    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenCalledWith({
        contentId: 102,
        action: 'WATCHED_LIKED',
        rating: 6,
      });
    });
    expect(
      (await screen.findAllByText(/"A Origem" avaliado com 6\/6 baldes \(Assistido \+ Gostou\)\./)).length,
    ).toBeGreaterThan(0);
  });

  it('exibe prévia pública navegável para visitante sem login e solicita login apenas em ações protegidas', async () => {
    mockIsAuthenticated = false;
    getDiscoveryMock.mockResolvedValue({
      items: [SAMPLE_MOVIE, SECOND_MOVIE],
      canUndo: false,
      isPublicPreview: true,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
    expect(screen.getByText(/Modo visitante — prévia pública de descoberta/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute('href', '/login');

    // Pular funciona localmente sem chamar backend
    fireEvent.click(screen.getByRole('button', { name: 'Pular' }));
    expect(screen.getByText('A Origem')).toBeInTheDocument();
    expect(swipeDiscoveryMock).not.toHaveBeenCalled();

    // Tentar avaliar abre prompt de login
    const ratingRow = screen.getByRole('group', {
      name: 'Avaliar A Origem de 1 a 6 baldes',
    });
    fireEvent.click(within(ratingRow).getByRole('button', { name: '5 baldes' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Entre para salvar suas ações');
    expect(updateLibraryItemMock).not.toHaveBeenCalled();
  });

  it('remove pílula "Para você" duplicada e isola gestos de swipe exclusivamente no card do pôster', async () => {
    render(<DescobertaPage />);

    const card = await screen.findByRole('article', { name: /Cartão de descoberta: Clube da Luta/i });
    expect(screen.queryByRole('button', { name: /Para você/i })).not.toBeInTheDocument();
    expect(card.className).not.toContain('cursor-grab');

    const poster = within(card).getByAltText('Pôster de Clube da Luta');
    const posterCardContainer = poster.parentElement!;
    expect(posterCardContainer.className).toContain('cursor-grab');
  });

  it('permite clicar no pôster no PC para abrir a ficha completa sem capturar o ponteiro', async () => {
    render(<DescobertaPage />);

    const link = await screen.findByRole('link', { name: 'Ver detalhes de Clube da Luta' });
    expect(link).toHaveAttribute('href', '/conteudo/101');
    expect(link).toHaveAttribute('draggable', 'false');

    const cardWrapper = link.parentElement!;
    const setPointerCaptureSpy = vi.fn();
    Object.defineProperty(cardWrapper, 'setPointerCapture', {
      value: setPointerCaptureSpy,
      configurable: true,
    });

    fireEvent.pointerDown(link, { pointerType: 'mouse', button: 0, clientX: 120, clientY: 200, pointerId: 1 });
    fireEvent.pointerUp(link, { pointerType: 'mouse', button: 0, clientX: 122, clientY: 201, pointerId: 1 });

    expect(setPointerCaptureSpy).not.toHaveBeenCalled();

    const wasNotPrevented = fireEvent.click(link);
    expect(wasNotPrevented).toBe(true);
    expect(swipeDiscoveryMock).not.toHaveBeenCalled();
  });

  it('executa swipe com mouse no PC quando ativado e respeita o botão de ativar/desativar swipe', async () => {
    swipeDiscoveryMock.mockResolvedValue({ canUndo: true });

    render(<DescobertaPage />);

    const link = await screen.findByRole('link', { name: 'Ver detalhes de Clube da Luta' });
    const cardWrapper = link.parentElement!;

    // Botão começa ativado por padrão
    const toggleBtn = screen.getByRole('button', { name: /Swipe: Ativado/i });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');

    // Arraste de mouse para a esquerda (> 65px) dispara WATCHED_LIKED
    fireEvent.pointerDown(cardWrapper, { pointerType: 'mouse', button: 0, clientX: 250, clientY: 200, pointerId: 2 });
    fireEvent.pointerMove(cardWrapper, { pointerType: 'mouse', button: 0, clientX: 220, clientY: 200, pointerId: 2 });
    fireEvent.pointerMove(cardWrapper, { pointerType: 'mouse', button: 0, clientX: 140, clientY: 200, pointerId: 2 });
    fireEvent.pointerUp(cardWrapper, { pointerType: 'mouse', button: 0, clientX: 140, clientY: 200, pointerId: 2 });

    await waitFor(() => {
      expect(swipeDiscoveryMock).toHaveBeenCalledWith({
        contentId: 101,
        action: 'WATCHED_LIKED',
      });
    });

    // Agora A Origem está no topo; desativa o Swipe pelo botão
    expect(await screen.findByText('A Origem')).toBeInTheDocument();
    fireEvent.click(toggleBtn);

    const disabledBtn = screen.getByRole('button', { name: /Swipe: Desativado/i });
    expect(disabledBtn).toHaveAttribute('aria-pressed', 'false');
    expect(window.localStorage.getItem('cinematch:discovery-swipe-enabled')).toBe('false');

    const secondLink = screen.getByRole('link', { name: 'Ver detalhes de A Origem' });
    const secondWrapper = secondLink.parentElement!;
    expect(secondWrapper.className).toContain('touch-auto');
    expect(secondWrapper.className).not.toContain('cursor-grab');

    swipeDiscoveryMock.mockClear();

    // Arraste com swipe desativado NÃO dispara swipeDiscovery
    fireEvent.pointerDown(secondWrapper, { pointerType: 'mouse', button: 0, clientX: 250, clientY: 200, pointerId: 3 });
    fireEvent.pointerMove(secondWrapper, { pointerType: 'mouse', button: 0, clientX: 120, clientY: 200, pointerId: 3 });
    fireEvent.pointerUp(secondWrapper, { pointerType: 'mouse', button: 0, clientX: 120, clientY: 200, pointerId: 3 });

    expect(swipeDiscoveryMock).not.toHaveBeenCalled();
    expect(screen.getByText('A Origem')).toBeInTheDocument();
  });

  it('filtra itens já assistidos da fila e não substitui baralho logado por prévia pública', async () => {
    getDiscoveryMock.mockResolvedValueOnce({
      items: [
        {
          ...SAMPLE_MOVIE,
          id: 999,
          title: 'Filme Já Assistido',
          userState: { isWatched: true, inWishlist: false },
        },
        SECOND_MOVIE,
      ],
      canUndo: false,
      isPublicPreview: false,
    });

    render(<DescobertaPage />);

    expect(await screen.findByText('A Origem')).toBeInTheDocument();
    expect(screen.queryByText('Filme Já Assistido')).not.toBeInTheDocument();

    // Se API retornar prévia pública para usuário autenticado após retry, exibe erro em vez de mostrar assistidos
    getDiscoveryMock.mockResolvedValue({
      items: [SAMPLE_MOVIE],
      canUndo: false,
      isPublicPreview: true,
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Séries' }));

    expect(
      await screen.findByText(/Não foi possível validar sua sessão para filtrar títulos assistidos/i),
    ).toBeInTheDocument();
    expect(screen.queryByText('Clube da Luta')).not.toBeInTheDocument();
  });

  it('exibe toast flutuante de Desfazer acima do menu mobile e oculta automaticamente após 7,5 segundos', async () => {
    swipeDiscoveryMock.mockResolvedValue({
      swipeId: 's-timer',
      action: 'WISHLIST',
      contentId: 101,
      canUndo: true,
    });

    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      render(<DescobertaPage />);

      expect(await screen.findByText('Clube da Luta')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Watchlist/i }));

      const undoBtn = await screen.findByRole('button', { name: /Desfazer/i });
      const toast = undoBtn.closest('[role="status"]')!;
      expect(toast).toBeInTheDocument();
      expect(toast.className).toContain('bottom-[calc(5.5rem+env(safe-area-inset-bottom))]');

      // Antes de 7,5s ainda visível
      await vi.advanceTimersByTimeAsync(7000);
      expect(screen.getByRole('button', { name: /Desfazer/i })).toBeInTheDocument();

      // Após 7,5s desaparece automaticamente
      await vi.advanceTimersByTimeAsync(600);
      await waitFor(() => {
        expect(screen.queryByRole('button', { name: /Desfazer/i })).not.toBeInTheDocument();
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
