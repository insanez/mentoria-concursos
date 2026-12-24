// Sininho do mentor: contador de avisos não lidos e lista dos mais recentes.
// Clicar num aviso abre a ficha do aluno já no bloco ou na meta do aviso.
import { useCallback, useEffect, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { Bell, CheckCircle2, Clock, Layers, TrendingDown, Trophy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { notificationsApi } from '@/lib/notifications-api';
import { notificationHeadline, notificationNumbers, timeAgo } from '@/lib/notification-text';
import type { MentorNotification } from '@/lib/notification-types';
import { cn } from '@/lib/utils';

const ICONS: Record<MentorNotification['kind'], typeof Bell> = {
  task_done: CheckCircle2,
  week_done: Trophy,
  student_idle: Clock,
  low_accuracy: TrendingDown,
  flashcards: Layers,
};
const ICON_TONE: Record<MentorNotification['kind'], string> = {
  task_done: 'text-emerald-600 dark:text-emerald-400',
  week_done: 'text-amber-500',
  student_idle: 'text-rose-600 dark:text-rose-400',
  low_accuracy: 'text-rose-600 dark:text-rose-400',
  flashcards: 'text-sky-600 dark:text-sky-400',
};

/** De quanto em quanto tempo o sininho procura avisos novos. */
const POLL_MS = 60_000;

export function NotificationBell({ onOpen }: { onOpen: (notification: MentorNotification) => void }) {
  const [items, setItems] = useState<MentorNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(true);
  // Ids que estavam não lidos quando a lista foi aberta (continuam destacados até fechar).
  const [highlight, setHighlight] = useState<Set<string>>(new Set());
  const loading = useRef(false);

  const load = useCallback(async () => {
    if (loading.current) return;
    loading.current = true;
    try {
      const list = await notificationsApi.list();
      setItems(list.items);
      setUnread(list.unread);
      setAvailable(true);
    } catch {
      // Sem Worker (npm run dev) ou sem rede: o sininho só fica sem número.
      setAvailable(false);
    } finally {
      loading.current = false;
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    const onFocus = () => void load();
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [load]);

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (next) {
      setHighlight(new Set(items.filter((n) => !n.read_at).map((n) => n.id)));
      if (unread > 0) {
        setUnread(0);
        const now = new Date().toISOString();
        setItems((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
        notificationsApi.markRead().catch(() => void load());
      }
    } else {
      setHighlight(new Set());
    }
  };

  const label = unread > 0 ? `Avisos: ${unread} não ${unread === 1 ? 'lido' : 'lidos'}` : 'Avisos';

  return (
    <DropdownMenu.Root open={open} onOpenChange={handleOpenChange}>
      <DropdownMenu.Trigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={label} title={label}>
          <Bell className="h-4 w-4" />
          {unread > 0 ? (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-none text-white">
              {unread > 99 ? '99+' : unread}
            </span>
          ) : null}
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={8}
          className="z-50 w-[min(22rem,calc(100vw-1rem))] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <span className="text-sm font-semibold">Avisos</span>
            <span className="text-[11px] text-muted-foreground">Conclusões, flashcards e alertas</span>
          </div>
          <div className="max-h-[min(26rem,70vh)] overflow-y-auto py-1">
            {!available ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                Não foi possível carregar os avisos agora.
              </p>
            ) : items.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                Nenhum aviso ainda. Quando um aluno concluir um bloco ou uma meta, estudar flashcards, ficar parado ou cair no acerto, aparece aqui.
              </p>
            ) : (
              items.map((n) => {
                const Icon = ICONS[n.kind] ?? CheckCircle2;
                const fresh = highlight.has(n.id);
                return (
                  <DropdownMenu.Item
                    key={n.id}
                    onSelect={() => onOpen(n)}
                    className={cn(
                      'flex cursor-pointer gap-2.5 px-3 py-2 outline-none data-[highlighted]:bg-accent',
                      fresh && 'bg-primary/5',
                    )}
                  >
                    <Icon
                      className={cn(
                        'mt-0.5 h-4 w-4 shrink-0',
                        ICON_TONE[n.kind] ?? ICON_TONE.task_done,
                      )}
                    />
                    <span className="min-w-0 flex-1">
                      <span className={cn('block text-xs leading-snug', fresh ? 'font-semibold' : 'font-medium')}>
                        {notificationHeadline(n)}
                      </span>
                      {n.detail ? (
                        <span className="block truncate text-[11px] text-muted-foreground">{n.detail}</span>
                      ) : null}
                      <span className="mt-0.5 block text-[11px] text-muted-foreground">
                        {notificationNumbers(n)} · {timeAgo(n.created_at)}
                      </span>
                    </span>
                    {fresh ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="novo" /> : null}
                  </DropdownMenu.Item>
                );
              })
            )}
          </div>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
