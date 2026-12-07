import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CineStreamHomePage from '../page';

const getCinestreamCatalogMock = vi.fn();
const listCinestreamAddonsMock = vi.fn();
const getCinestreamAddonCatalogMock = vi.fn();
const importCinestreamAddonMock = vi.fn();
const updateCinestreamAddonPreferenceMock = vi.fn();
const removeCinestreamAddonMock = vi.fn();
const getAddonStoreCategoriesMock = vi.fn();
const getAddonStoreRisingMock = vi.fn();
const listAddonStoreAddonsMock = vi.fn();
const getAddonStoreDetailMock = vi.fn();
const installStoreAddonMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
    user: { id: 'u1', name: 'Leo' },
  }),
}));

vi.mock('@/lib/cinestream-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/cinestream-api')>();
  return {
    ...actual,
    getCinestreamCatalog: (...args: unknown[]) => getCinestreamCatalogMock(...args),
  };
});

vi.mock('@/lib/cinestream-addons-api', () => ({
  listCinestreamAddons: (...args: unknown[]) => listCinestreamAddonsMock(...args),
  getCinestreamAddonCatalog: (...args: unknown[]) => getCinestreamAddonCatalogMock(...args),
  importCinestreamAddon: (...args: unknown[]) => importCinestreamAddonMock(...args),
  updateCinestreamAddonPreference: (...args: unknown[]) =>
    updateCinestreamAddonPreferenceMock(...args),
  removeCinestreamAddon: (...args: unknown[]) => removeCinestreamAddonMock(...args),
  getAddonStoreCategories: (...args: unknown[]) => getAddonStoreCategoriesMock(...args),
  getAddonStoreRising: (...args: unknown[]) => getAddonStoreRisingMock(...args),
  listAddonStoreAddons: (...args: unknown[]) => listAddonStoreAddonsMock(...args),
  getAddonStoreDetail: (...args: unknown[]) => getAddonStoreDetailMock(...args),
  installStoreAddon: (...args: unknown[]) => installStoreAddonMock(...args),
}));

const BASE_ADDON_SUMMARY = {
  uuid: 'uuid-1',
  slug: 'bxstreams',
  manifestId: 'com.bxstreams',
  name: 'BXStreams',
  version: '1.0.3',
  description: 'Filmes e séries em português',
  logoUrl: 'https://bxteam.cloud/logo.jpg',
  directoryUrl: 'https://stremio-addons.net/addons/bxstreams',
  manifestUrl: 'https://bxteam.cloud/manifest.json',
  configureUrl: null,
  stars: 17,
  recentStars: 14,
  nsfw: false,
  categories: [{ name: 'movies', slug: 'movies' }],
  types: ['movie', 'series'],
  resources: ['stream'],
  hasCatalogs: false,
  requiresConfiguration: false,
  isP2pOnly: false,
  compatible: true,
  compatibilityNote: null,
  createdAt: '2026-12-05T05:00:45.476Z',
  updatedAt: '2026-12-07T00:03:37.660Z',
};

const SECOND_ADDON_SUMMARY = {
  ...BASE_ADDON_SUMMARY,
  uuid: 'uuid-2',
  slug: 'muft',
  manifestId: 'community.muft',
  name: 'Muft',
  description: 'Catálogo gratuito indiano',
  manifestUrl: 'https://muft.example.org/manifest.json',
  stars: 9,
  recentStars: undefined,
  categories: [{ name: 'tv shows', slug: 'tv+shows' }],
};

describe('Loja de Addons no Claquet TV+ (/stream)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    getCinestreamCatalogMock.mockReset();
    listCinestreamAddonsMock.mockReset();
    getCinestreamAddonCatalogMock.mockReset();
    importCinestreamAddonMock.mockReset();
    getAddonStoreCategoriesMock.mockReset();
    getAddonStoreRisingMock.mockReset();
    listAddonStoreAddonsMock.mockReset();
    getAddonStoreDetailMock.mockReset();
    installStoreAddonMock.mockReset();

    getCinestreamCatalogMock.mockResolvedValue({
      hero: null,
      shelves: [],
      genres: [],
      providers: [],
      providerErrors: [],
    });
    listCinestreamAddonsMock.mockResolvedValue({
      items: [
        {
          id: 'installed-bx',
          addonKey: 'user:u1:com.bxstreams',
          manifestId: 'com.bxstreams',
          name: 'BXStreams',
          version: '1.0.3',
          description: 'BXStreams instalado da loja',
          logoUrl: null,
          protocol: 'STREMIO',
          trustLevel: 'COMMUNITY',
          status: 'ACTIVE',
          isGlobalDefault: false,
          isBlocked: false,
          blockReason: null,
          enabledForUser: true,
          priority: 100,
          canUninstall: true,
          configurable: false,
          resources: ['stream'],
          types: ['movie', 'series'],
          catalogsCount: 0,
          lastError: null,
        },
        {
          id: 'installed-ff',
          addonKey: 'global:com.fenixflix',
          manifestId: 'com.fenixflix',
          name: 'FenixFlix',
          version: '1.3.2',
          description: 'FenixFlix padrão',
          logoUrl: null,
          protocol: 'STREMIO',
          trustLevel: 'GLOBAL_DEFAULT',
          status: 'ACTIVE',
          isGlobalDefault: true,
          isBlocked: false,
          blockReason: null,
          enabledForUser: true,
          priority: 200,
          canUninstall: false,
          configurable: false,
          resources: ['stream', 'catalog'],
          types: ['movie', 'series'],
          catalogsCount: 6,
          lastError: null,
        },
      ],
    });
    getCinestreamAddonCatalogMock.mockResolvedValue({ shelves: [], errors: [] });
    getAddonStoreCategoriesMock.mockResolvedValue({
      categories: [
        { name: 'movies', slug: 'movies' },
        { name: 'tv shows', slug: 'tv+shows' },
      ],
      attributionUrl: 'https://stremio-addons.net',
    });
    getAddonStoreRisingMock.mockResolvedValue({
      addons: [BASE_ADDON_SUMMARY],
      attributionUrl: 'https://stremio-addons.net',
    });
    listAddonStoreAddonsMock.mockResolvedValue({
      addons: [BASE_ADDON_SUMMARY, SECOND_ADDON_SUMMARY],
      pagination: {
        page: 1,
        limit: 18,
        total: 36,
        totalPages: 2,
        hasNextPage: true,
        hasPreviousPage: false,
        nextCursor: 'cursor-1',
      },
      attributionUrl: 'https://stremio-addons.net',
    });
    getAddonStoreDetailMock.mockResolvedValue({
      addon: {
        ...SECOND_ADDON_SUMMARY,
        documentation: 'Documentação completa do Muft.',
        idPrefixes: ['tt'],
        catalogsCount: 1,
      },
      attributionUrl: 'https://stremio-addons.net',
    });
    installStoreAddonMock.mockResolvedValue({
      addon: {
        id: 'installed-muft',
        manifestId: 'community.muft',
        name: 'Muft',
      },
    });
  });

  it('navega para Loja de Addons, exibe seções, filtra, pagina, abre detalhes e instala add-on', async () => {
    render(<CineStreamHomePage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Loja de Addons' }));

    expect(await screen.findByRole('heading', { name: 'Loja de Addons' })).toBeInTheDocument();
    expect(await screen.findByText('Addons em destaque')).toBeInTheDocument();
    expect(screen.getByText('Addons em alta')).toBeInTheDocument();
    expect(screen.getByText('stremio-addons.net')).toBeInTheDocument();

    // BXStreams já está instalado globalmente -> badge "Instalado" visível
    expect(screen.getAllByText('Instalado').length).toBeGreaterThan(0);

    // Abrir detalhes do Muft e instalar pelo modal
    const detailButtons = screen.getAllByRole('button', { name: /Detalhes/i });
    fireEvent.click(detailButtons[detailButtons.length - 1]);

    expect(await screen.findByText('Documentação completa do Muft.')).toBeInTheDocument();

    // Atualiza lista instalada após instalar
    listCinestreamAddonsMock.mockResolvedValueOnce({
      items: [
        { manifestId: 'com.fenixflix', id: 'installed-ff', name: 'FenixFlix', isGlobalDefault: true },
        { manifestId: 'com.bxstreams', id: 'installed-bx', name: 'BXStreams' },
        { manifestId: 'community.muft', id: 'installed-muft', name: 'Muft', canUninstall: true },
      ],
    });

    fireEvent.click(screen.getByRole('button', { name: /Instalar no Claquet TV\+/i }));
    await waitFor(() => {
      expect(installStoreAddonMock).toHaveBeenCalledWith({
        uuidOrSlug: 'muft',
        manifestUrl: undefined,
      });
    });

    // Filtra diretamente por Instalados dentro da Loja antes de pesquisar
    fireEvent.click(screen.getByRole('button', { name: /Instalados \(3\)/i }));
    expect(await screen.findByText('Add-ons instalados (3)')).toBeInTheDocument();
    expect(screen.getByText('Padrão')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar todos da loja' }));

    // Pesquisa e filtro por categoria
    fireEvent.click(screen.getByRole('button', { name: /tv shows/i }));
    await waitFor(() => {
      expect(listAddonStoreAddonsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: 'tv+shows', page: 1 }),
      );
    });

    const searchBox = screen.getByLabelText('Pesquisar na Loja de Addons');
    fireEvent.change(searchBox, { target: { value: 'legendas' } });
    fireEvent.submit(searchBox.closest('form')!);
    await waitFor(() => {
      expect(listAddonStoreAddonsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'legendas', page: 1 }),
      );
    });

    // Toggle Catálogo próprio dos add-ons libera add-ons de catálogo na Loja
    fireEvent.click(screen.getByRole('switch', { name: /Usar catálogo próprio dos add-ons/i }));
    await waitFor(() => {
      expect(listAddonStoreAddonsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ includeCatalogs: true }),
      );
    });

    // Paginação para página 2
    fireEvent.click(screen.getByRole('button', { name: /Próxima/i }));
    await waitFor(() => {
      expect(listAddonStoreAddonsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
      );
    });
  });

  it('mantém Adicionar addon por URL funcional mesmo quando a API do diretório falha e preserva aba Add-ons', async () => {
    listAddonStoreAddonsMock.mockRejectedValue(
      new Error('O diretório externo de add-ons está temporariamente indisponível.'),
    );
    importCinestreamAddonMock.mockResolvedValue({
      addon: { id: 'custom-1', name: 'Custom Stremio' },
    });

    render(<CineStreamHomePage />);

    fireEvent.click(screen.getByRole('tab', { name: 'Loja de Addons' }));

    expect(
      await screen.findByText(/Não foi possível consultar o catálogo externo agora/i),
    ).toBeInTheDocument();

    // Mesmo com falha do diretório, Adicionar addon por URL continua funcional
    fireEvent.click(screen.getAllByRole('button', { name: /Adicionar addon por URL/i })[0]);
    const urlInput = await screen.findByLabelText(/URL do manifesto Stremio/i);
    fireEvent.change(urlInput, { target: { value: 'https://custom.example.org/manifest.json' } });
    fireEvent.click(screen.getByRole('button', { name: /Importar add-on/i }));

    await waitFor(() => {
      expect(importCinestreamAddonMock).toHaveBeenCalledWith(
        'https://custom.example.org/manifest.json',
      );
    });

    // Retorna para a aba Meus Add-ons normalmente
    fireEvent.click(screen.getByRole('tab', { name: /Meus Add-ons/i }));
    expect(await screen.findByRole('heading', { name: 'FenixFlix' })).toBeInTheDocument();
  });
});
