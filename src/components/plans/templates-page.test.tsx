import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { TemplatesPage } from './templates-page';

const { importTemplates, refreshData } = vi.hoisted(() => ({
  importTemplates: vi.fn(),
  refreshData: vi.fn(async () => {}),
}));

vi.mock('@/lib/api', () => ({ isLocalDevMode: false }));
vi.mock('@/lib/mentoria-context', () => ({ useMentoria: () => ({ refreshData }) }));
vi.mock('@/lib/plans-api', () => ({
  plansApi: { overview: async () => ({ templates: [], assignments: [] }), importTemplates },
}));

it('importar modelos recarrega os dados do app, para o concurso novo aparecer no convite', async () => {
  importTemplates.mockResolvedValue({
    templates: 4, weeks: 41, tasks: 401, essays: 41, inserted: 10, updated: 0, studentBlocksAdded: 0, studentTasksAdded: 0,
  });
  render(<TemplatesPage />);
  expect(refreshData).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /importar modelos/i }));
  await waitFor(() => expect(refreshData).toHaveBeenCalledTimes(1));
  expect(await screen.findByText(/Modelos importados: 4 planos/)).toBeTruthy();
});
