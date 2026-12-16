import type { ResourceLink } from '@/types/database';

export const selectClass =
  'h-9 w-full rounded-md border border-border bg-card px-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Um link por linha: "Título | https://..." ou só a URL. */
export function linksToText(links: ResourceLink[]): string {
  return links.map((l) => (l.title && l.title !== l.url ? `${l.title} | ${l.url}` : l.url)).join('\n');
}

export function textToLinks(text: string): ResourceLink[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [a, b] = line.split('|').map((p) => p.trim());
      return b ? { title: a, url: b } : { title: a, url: a };
    })
    .filter((l) => /^https?:\/\//i.test(l.url));
}

