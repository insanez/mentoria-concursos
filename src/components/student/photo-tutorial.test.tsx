import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RankBadge } from '@/components/shared/rank-badge';
import { PhotoTutorial } from './photo-tutorial';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('foto no brasão', () => {
  it('o tutorial abre a tela da foto e não volta a aparecer', () => {
    const onOpenPhoto = vi.fn();
    render(<PhotoTutorial onOpenPhoto={onOpenPhoto} />);
    fireEvent.click(screen.getByRole('button', { name: 'Colocar minha foto' }));
    expect(onOpenPhoto).toHaveBeenCalledTimes(1);
    cleanup();
    render(<PhotoTutorial onOpenPhoto={onOpenPhoto} />);
    expect(screen.queryByText(/sua foto dentro do brasão/)).toBeNull();
  });

  it('se a foto não abrir, volta o brasão com a letra', () => {
    const { container } = render(<RankBadge rank="C" photo="/api/photos/x" />);
    expect(container.querySelector('svg')).not.toBeNull();
    fireEvent.error(container.querySelector('image[href="/api/photos/x"]')!);
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByAltText('Rank C').getAttribute('src')).toBe('/ranks/rank-c.png');
  });
});
