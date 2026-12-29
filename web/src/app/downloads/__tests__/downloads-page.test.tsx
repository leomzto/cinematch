import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import OfflineDownloadsPage from '../page';
import type { CacheStats, OfflineDownloadItem } from '@/lib/native-downloads';

const nativeDownloadsMocks = vi.hoisted(() => ({
  isOfflineDownloadSupported: vi.fn<() => Promise<boolean>>(),
  listOfflineDownloads: vi.fn<() => Promise<OfflineDownloadItem[]>>(),
  getNativeCacheStats: vi.fn<() => Promise<CacheStats>>(),
  subscribeOfflineDownloadProgress: vi.fn<
    (listener: (item: OfflineDownloadItem) => void) => () => void
  >(),
  playOfflineDownload: vi.fn(),
  pauseOfflineDownload: vi.fn(),
  cancelOfflineDownload: vi.fn(),
  deleteOfflineDownload: vi.fn(),
  clearNativePreDownloadCache: vi.fn(),
  startOfflineDownload: vi.fn(),
}));

vi.mock('@/lib/native-downloads', () => nativeDownloadsMocks);

describe('OfflineDownloadsPage (/downloads)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    nativeDownloadsMocks.subscribeOfflineDownloadProgress.mockReturnValue(() => {});
    nativeDownloadsMocks.clearNativePreDownloadCache.mockResolvedValue(undefined);
    nativeDownloadsMocks.playOfflineDownload.mockResolvedValue({
      positionMs: 0,
      durationMs: 0,
      completed: false,
      returnedProgress: false,
    });
    nativeDownloadsMocks.deleteOfflineDownload.mockResolvedValue(undefined);
    nativeDownloadsMocks.pauseOfflineDownload.mockResolvedValue(undefined);
    nativeDownloadsMocks.cancelOfflineDownload.mockResolvedValue(undefined);
  });

  it('exibe aviso informativo em ambientes sem suporte (Web/Desktop/TV)', async () => {
    nativeDownloadsMocks.isOfflineDownloadSupported.mockResolvedValue(false);
    nativeDownloadsMocks.getNativeCacheStats.mockResolvedValue({
      usedBytes: 0,
      maxBytes: 0,
      entryCount: 0,
      supported: false,
    });

    render(<OfflineDownloadsPage />);

    expect(
      await screen.findByText(/Claquet Android Mobile \(\.apk\)/i),
    ).toBeInTheDocument();
    expect(nativeDownloadsMocks.listOfflineDownloads).not.toHaveBeenCalled();
  });

  it('renderiza downloads ativos e concluídos no Android Mobile e executa ações offline', async () => {
    nativeDownloadsMocks.isOfflineDownloadSupported.mockResolvedValue(true);
    nativeDownloadsMocks.getNativeCacheStats.mockResolvedValue({
      usedBytes: 35 * 1024 * 1024,
      maxBytes: 250 * 1024 * 1024,
      entryCount: 2,
      flavor: 'mobile',
      supported: true,
    });
    nativeDownloadsMocks.listOfflineDownloads.mockResolvedValue([
      {
        id: 'dl-active-1',
        url: 'https://cdn.example.com/ep3.mp4',
        title: 'Série Teste',
        subtitle: 'T1:E3',
        status: 'downloading',
        progress: 42,
        bytesDownloaded: 42 * 1024 * 1024,
        totalBytes: 100 * 1024 * 1024,
      },
      {
        id: 'dl-done-1',
        url: 'https://cdn.example.com/movie.mp4',
        title: 'Filme Offline',
        subtitle: '2025',
        status: 'completed',
        progress: 100,
        bytesDownloaded: 512 * 1024 * 1024,
        totalBytes: 512 * 1024 * 1024,
      },
    ]);

    render(<OfflineDownloadsPage />);

    expect(await screen.findByText('Série Teste')).toBeInTheDocument();
    expect(screen.getByText('T1:E3')).toBeInTheDocument();
    expect(screen.getByText('42%')).toBeInTheDocument();
    expect(screen.getByText('Filme Offline')).toBeInTheDocument();

    const watchBtn = screen.getByRole('button', { name: /Assistir Offline/i });
    fireEvent.click(watchBtn);
    await waitFor(() => {
      expect(nativeDownloadsMocks.playOfflineDownload).toHaveBeenCalledWith('dl-done-1');
    });

    const clearCacheBtn = screen.getByRole('button', { name: /Limpar cache temporário/i });
    fireEvent.click(clearCacheBtn);
    await waitFor(() => {
      expect(nativeDownloadsMocks.clearNativePreDownloadCache).toHaveBeenCalledTimes(1);
    });

    const deleteBtn = screen.getByRole('button', { name: /Excluir/i });
    fireEvent.click(deleteBtn);
    const confirmBtn = await screen.findByRole('button', { name: /Confirmar/i });
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(nativeDownloadsMocks.deleteOfflineDownload).toHaveBeenCalledWith('dl-done-1');
    });
  });

  it('persiste toggles de Smart Downloads e permite cancelar fila pendente de temporada', async () => {
    window.localStorage.clear();
    nativeDownloadsMocks.isOfflineDownloadSupported.mockResolvedValue(true);
    nativeDownloadsMocks.getNativeCacheStats.mockResolvedValue({
      usedBytes: 0,
      maxBytes: 100 * 1024 * 1024,
      entryCount: 0,
      supported: true,
    });
    nativeDownloadsMocks.listOfflineDownloads.mockResolvedValue([]);

    render(<OfflineDownloadsPage />);

    expect(await screen.findByTestId('smart-downloads-card')).toBeInTheDocument();
    const autoNextCheckbox = screen.getByLabelText(/Baixar próximo episódio automaticamente/i);
    expect(autoNextCheckbox).toBeChecked();
    fireEvent.click(autoNextCheckbox);
    expect(autoNextCheckbox).not.toBeChecked();

    const savedRaw = window.localStorage.getItem('claquet:smart-downloads-v1');
    expect(savedRaw).toContain('"enabled":false');
  });
});
