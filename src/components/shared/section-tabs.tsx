import { NavLink } from '@/components/shared/nav-link';
import { cn } from '@/lib/utils';

/** Abas dentro de uma tela. São links, então abrem em nova aba do navegador. */
export function SectionTabs<T extends string>({
  label,
  items,
  active,
  hrefOf,
  onSelect,
}: {
  label: string;
  items: { id: T; label: string }[];
  active: T;
  hrefOf: (id: T) => string;
  onSelect: (id: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-border">
      {items.map((s) => (
        <NavLink
          key={s.id}
          href={hrefOf(s.id)}
          role="tab"
          aria-selected={active === s.id}
          onNavigate={() => onSelect(s.id)}
          className={cn(
            '-mb-px shrink-0 cursor-pointer border-b-2 px-2.5 py-2 text-sm sm:px-3.5',
            active === s.id
              ? 'border-primary font-semibold text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground',
          )}
        >
          {s.label}
        </NavLink>
      ))}
    </div>
  );
}
