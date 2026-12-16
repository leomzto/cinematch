import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from '../Button';

describe('Button', () => {
  it('renderiza texto e respeita disabled', () => {
    render(<Button disabled>Entrar</Button>);
    const btn = screen.getByRole('button', { name: 'Entrar' });
    expect(btn).toBeDisabled();
  });
});
