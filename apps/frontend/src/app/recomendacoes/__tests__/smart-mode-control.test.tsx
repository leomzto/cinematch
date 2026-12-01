import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SmartModeControl } from '@/components/smart/SmartModeControl';

describe('SmartModeControl', () => {
  it('mantém explicação oculta por padrão, exibe ao clicar em Info e inclui Mix de conteúdo na Configuração rápida', () => {
    const onToggle = vi.fn();
    const onUpdateSmartSettings = vi.fn();

    render(
      <SmartModeControl
        enabled={true}
        onToggle={onToggle}
        onUpdateSmartSettings={onUpdateSmartSettings}
        settings={{
          smartEnabled: true,
          personalizationLevel: 'MEDIUM',
          boldness: 'MEDIUM',
          moviePopularity: 'BALANCED',
          seriesPopularity: 'BALANCED',
          eraPreference: 'BALANCED',
          contentMix: 'BALANCED',
          learningEnabled: true,
        }}
      />,
    );

    // Texto explicativo NÃO deve estar visível por padrão
    expect(screen.queryByText(/ordena os títulos usando seu perfil de gosto/i)).not.toBeInTheDocument();

    const infoButton = screen.getByRole('button', { name: 'O que faz o Modo SMART?' });
    expect(infoButton).toHaveAttribute('aria-expanded', 'false');

    // Abre painel informativo sob demanda
    fireEvent.click(infoButton);
    expect(infoButton).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/ordena os títulos usando seu perfil de gosto/i)).toBeInTheDocument();

    // Abre Configuração rápida e altera Mix de conteúdo
    const fastConfigBtn = screen.getByRole('button', { name: /Configuração rápida/i });
    fireEvent.click(fastConfigBtn);

    const mixGroup = screen.getByRole('group', { name: 'Mix de conteúdo' });
    fireEvent.click(within(mixGroup).getByRole('button', { name: 'Priorizar séries' }));

    expect(onUpdateSmartSettings).toHaveBeenCalledWith({ contentMix: 'PRIORITIZE_SERIES' });
  });
});
