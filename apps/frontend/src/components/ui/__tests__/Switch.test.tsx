import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from '../Switch';

describe('Switch', () => {
  it('renderiza role="switch", aria-checked, rótulo ON/OFF e dispara onChange', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <Switch checked={true} onChange={onChange} ariaLabel="Alternar Modo SMART" />,
    );

    const switchEl = screen.getByRole('switch', { name: 'Alternar Modo SMART' });
    expect(switchEl).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText('ON')).toBeInTheDocument();

    fireEvent.click(switchEl);
    expect(onChange).toHaveBeenCalledWith(false);

    rerender(<Switch checked={false} onChange={onChange} ariaLabel="Alternar Modo SMART" />);
    expect(switchEl).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText('OFF')).toBeInTheDocument();
  });
});
