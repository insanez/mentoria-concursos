import { ExternalLink, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatAccuracy } from '@/lib/domain';
import type { ActivityType, ResourceLink, TopicStatus } from '@/types/database';

export function TopicStatusBadge({ status }: { status: TopicStatus }) {
  if (status === 'estudado') {
    return <Badge variant="success">Estudado</Badge>;
  }
  if (status === 'em_andamento') {
    return <Badge variant="warning">Em andamento</Badge>;
  }
  return <Badge variant="muted">Não iniciado</Badge>;
}

export function AccuracyBadge({
  percent,
  lowThreshold = 65,
}: {
  percent: number | null;
  lowThreshold?: number;
}) {
  if (percent === null) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  if (percent >= 75) {
    return <Badge variant="success">{formatAccuracy(percent)}</Badge>;
  }
  if (percent >= lowThreshold) {
    return <Badge variant="warning">{formatAccuracy(percent)}</Badge>;
  }
  return <Badge variant="danger">{formatAccuracy(percent)}</Badge>;
}

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  teoria: 'Teoria',
  questoes: 'Questões',
  revisao: 'Revisão',
  simulado: 'Simulado',
};

export function ActivityTypeBadge({ type }: { type: ActivityType }) {
  const variant =
    type === 'teoria'
      ? 'outline'
      : type === 'revisao'
        ? 'warning'
        : type === 'simulado'
          ? 'default'
          : 'secondary';
  return <Badge variant={variant}>{ACTIVITY_TYPE_LABELS[type]}</Badge>;
}

export function ClickableLinks({ links }: { links: ResourceLink[] }) {
  if (!links || links.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {links.map((link, idx) => {
        const href = /^https?:\/\//i.test(link.url)
          ? link.url
          : `https://${link.url}`;
        return (
          <a
            key={`${link.url}-${idx}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-2 py-0.5 text-xs text-foreground hover:bg-accent transition-colors"
          >
            <ExternalLink className="h-3 w-3 shrink-0 text-muted-foreground" />
            <span className="truncate max-w-[180px]">
              {link.title || link.url}
            </span>
          </a>
        );
      })}
    </div>
  );
}

export function LinksEditor({
  links,
  onChange,
}: {
  links: ResourceLink[];
  onChange: (next: ResourceLink[]) => void;
}) {
  const addLink = () => {
    onChange([...links, { title: '', url: '' }]);
  };

  const updateAt = (index: number, field: 'title' | 'url', value: string) => {
    onChange(
      links.map((item, idx) =>
        idx === index ? { ...item, [field]: value } : item,
      ),
    );
  };

  const removeAt = (index: number) => {
    onChange(links.filter((_, idx) => idx !== index));
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium">Links</span>
        <Button type="button" variant="outline" size="xs" onClick={addLink}>
          <Plus className="h-3 w-3" />
          Adicionar link
        </Button>
      </div>
      {links.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nenhum link cadastrado.</p>
      ) : (
        <div className="space-y-1.5">
          {links.map((link, idx) => (
            <div key={idx} className="flex gap-1.5 items-center">
              <Input
                placeholder="Título (ex.: TEC Concursos)"
                value={link.title}
                onChange={(e) => updateAt(idx, 'title', e.target.value)}
                className="h-8 text-xs"
              />
              <Input
                placeholder="https://..."
                value={link.url}
                onChange={(e) => updateAt(idx, 'url', e.target.value)}
                className="h-8 text-xs"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                onClick={() => removeAt(idx)}
                aria-label="Remover link"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
