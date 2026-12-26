/** Turma do aluno (sigla do concurso do plano). */
export function GroupTag({ group }: { group: string }) {
  return (
    <span className="mr-1.5 inline-block rounded bg-muted px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-foreground/80">
      {group}
    </span>
  );
}
