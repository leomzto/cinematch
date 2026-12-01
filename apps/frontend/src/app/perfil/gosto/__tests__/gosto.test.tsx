import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PerfilGostoPage from '../page';

const getTasteProfilesMock = vi.fn();
const createTasteProfileMock = vi.fn();
const updateTasteProfileMock = vi.fn();
const deleteTasteProfileMock = vi.fn();
const updateTasteProfileWeightsMock = vi.fn();
const resetTasteProfileMock = vi.fn();
const setTasteLearningEnabledMock = vi.fn();
const recomputeTasteProfileMock = vi.fn();

vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock('@/lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/api')>();
  return {
    ...actual,
    getTasteProfiles: (...args: unknown[]) => getTasteProfilesMock(...args),
    createTasteProfile: (...args: unknown[]) => createTasteProfileMock(...args),
    updateTasteProfile: (...args: unknown[]) => updateTasteProfileMock(...args),
    deleteTasteProfile: (...args: unknown[]) => deleteTasteProfileMock(...args),
    updateTasteProfileWeights: (...args: unknown[]) => updateTasteProfileWeightsMock(...args),
    resetTasteProfile: (...args: unknown[]) => resetTasteProfileMock(...args),
    setTasteLearningEnabled: (...args: unknown[]) => setTasteLearningEnabledMock(...args),
    recomputeTasteProfile: (...args: unknown[]) => recomputeTasteProfileMock(...args),
  };
});

const SAMPLE_TASTE = {
  learningEnabled: true,
  profiles: [
    {
      id: 'prof-1',
      kind: 'GENERAL' as const,
      name: 'Perfil Geral',
      isActive: true,
      learningSince: '2026-06-01T12:00:00Z',
    },
    {
      id: 'prof-2',
      kind: 'CLUSTER' as const,
      name: 'Maratona Terror',
      isActive: false,
      learningSince: '2026-10-01T12:00:00Z',
    },
  ],
  activeProfile: {
    id: 'prof-1',
    kind: 'GENERAL' as const,
    name: 'Perfil Geral',
    isActive: true,
    learningSince: '2026-06-01T12:00:00Z',
    weights: [
      {
        profileId: 'prof-1',
        dimension: 'GENRE',
        refKey: '878',
        label: 'Ficção científica',
        learnedWeight: 3.5,
        manualWeight: null,
        effectiveWeight: 3.5,
        updatedAt: '2026-11-28T00:00:00Z',
      },
    ],
    snapshots: [
      {
        id: 'snap-1',
        takenAt: '2026-11-25T15:00:00Z',
        weights: [
          {
            dimension: 'GENRE',
            refKey: '878',
            label: 'Ficção científica',
            effectiveWeight: 3.0,
          },
        ],
      },
    ],
  },
};

describe('PerfilGostoPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTasteProfilesMock.mockResolvedValue(SAMPLE_TASTE);
  });

  it('pausa aprendizado, ajusta peso manual, recalcula e exibe snapshots', async () => {
    setTasteLearningEnabledMock.mockResolvedValue({ learningEnabled: false });
    updateTasteProfileWeightsMock.mockResolvedValue({
      ...SAMPLE_TASTE.activeProfile,
      weights: [
        {
          ...SAMPLE_TASTE.activeProfile.weights[0],
          manualWeight: 6,
          effectiveWeight: 6,
        },
      ],
    });
    recomputeTasteProfileMock.mockResolvedValue(SAMPLE_TASTE.activeProfile);

    render(<PerfilGostoPage />);

    expect(await screen.findByText('Perfil ativo: Perfil Geral')).toBeInTheDocument();
    expect(screen.getByText('Ficção científica')).toBeInTheDocument();
    expect(screen.getByText('Maratona Terror')).toBeInTheDocument();
    expect(screen.getByText(/Ficção científica: \+3\.0/)).toBeInTheDocument();

    // Pause learning
    fireEvent.click(screen.getByRole('button', { name: /Pausar aprendizado/i }));
    await waitFor(() => {
      expect(setTasteLearningEnabledMock).toHaveBeenCalledWith(false);
    });

    // Change manual weight via numeric input
    fireEvent.change(screen.getByLabelText('Valor numérico de Ficção científica'), {
      target: { value: '6' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Salvar pesos/i }));

    await waitFor(() => {
      expect(updateTasteProfileWeightsMock).toHaveBeenCalledWith('prof-1', [
        { dimension: 'GENRE', refKey: '878', manualWeight: 6 },
      ]);
    });

    // Recompute from history
    fireEvent.click(screen.getByRole('button', { name: /Recalcular com histórico/i }));
    await waitFor(() => {
      expect(recomputeTasteProfileMock).toHaveBeenCalledWith('prof-1');
    });
  });

  it('permite confirmar reset de aprendizado', async () => {
    resetTasteProfileMock.mockResolvedValue({
      ...SAMPLE_TASTE.activeProfile,
      weights: [],
    });

    render(<PerfilGostoPage />);
    expect(await screen.findByText('Perfil ativo: Perfil Geral')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Resetar aprendizado/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar reset/i }));

    await waitFor(() => {
      expect(resetTasteProfileMock).toHaveBeenCalledWith('prof-1');
    });
  });
});
