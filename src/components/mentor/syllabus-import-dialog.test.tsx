import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SyllabusImportDialog } from './syllabus-import-dialog';

describe('SyllabusImportDialog', () => {
  it('permite editar, unir linhas e reestruturar a pre-visualizacao antes de importar', async () => {
    const onImport = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();

    render(
      <SyllabusImportDialog
        open
        onOpenChange={onOpenChange}
        onImport={onImport}
      />,
    );

    const textarea = screen.getByPlaceholderText(/Cole aqui o texto do edital/i);
    fireEvent.change(textarea, {
      target: {
        value: 'DIREITO PENAL\n1 Teoria do crime\n2 Fato típico\n3 Concurso de pessoas',
      },
    });

    expect(screen.getByDisplayValue('DIREITO PENAL')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Teoria do crime')).toBeInTheDocument();

    // Rebaixa "Fato típico" (2o assunto) para subtopico de "Teoria do crime"
    const demoteButtons = screen.getAllByRole('button', {
      name: 'Tornar subtópico do anterior',
    });
    fireEvent.click(demoteButtons[0]);

    // Importa e valida a arvore resultante
    fireEvent.click(screen.getByRole('button', { name: 'Importar para o edital' }));

    await waitFor(() => {
      expect(onImport).toHaveBeenCalledWith([
        {
          name: 'DIREITO PENAL',
          topics: [
            { title: 'Teoria do crime', subtopics: ['Fato típico'] },
            { title: 'Concurso de pessoas', subtopics: [] },
          ],
        },
      ]);
    });
  });

  it('preenche a pre-visualizacao ao usar Organizar com IA', async () => {
    const onImport = vi.fn().mockResolvedValue(undefined);
    const aiParser = vi.fn().mockResolvedValue([
      {
        name: 'Direito Administrativo',
        topics: [{ title: 'Atos administrativos', subtopics: ['Requisitos'] }],
      },
    ]);

    render(
      <SyllabusImportDialog
        open
        onOpenChange={vi.fn()}
        onImport={onImport}
        aiParser={aiParser}
      />,
    );

    const textarea = screen.getByPlaceholderText(/Cole aqui o texto do edital/i);
    fireEvent.change(textarea, {
      target: { value: 'texto baguncado de edital' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Organizar com IA/i }));

    await waitFor(() => {
      expect(aiParser).toHaveBeenCalledWith('texto baguncado de edital');
      expect(
        screen.getByDisplayValue('Direito Administrativo'),
      ).toBeInTheDocument();
      expect(
        screen.getByDisplayValue('Atos administrativos'),
      ).toBeInTheDocument();
      expect(screen.getByDisplayValue('Requisitos')).toBeInTheDocument();
    });
  });
});
