import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PopcornRating } from '../PopcornRating';
import { RatingSegments } from '../RatingSegments';

describe('PopcornRating & RatingSegments', () => {
  it('renderiza variante cards com 6 baldes e dispara onChange e limpeza', () => {
    const onChange = vi.fn();
    render(<PopcornRating variant="cards" value={4} onChange={onChange} />);

    expect(screen.getByRole('group')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '4 baldes' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: '6 baldes' }));
    expect(onChange).toHaveBeenCalledWith(6);

    fireEvent.click(screen.getByRole('button', { name: /Limpar nota/i }));
    expect(onChange).toHaveBeenCalledWith(null);
  });

  it('renderiza RatingSegments com 6 segmentos e legenda numérica', () => {
    render(<RatingSegments value={5} />);

    const label = screen.getByLabelText('Nota 5 de 6');
    expect(label).toBeInTheDocument();
    expect(label).toHaveTextContent('5/6');
  });
});
