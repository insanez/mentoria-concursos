import type React from 'react';
import { isPlainClick } from '@/lib/nav-url';

/**
 * Link do menu: clique normal troca de aba sem recarregar; clique do meio, Ctrl+clique
 * e o botão direito ("Abrir link em nova aba") abrem o endereço em outra aba.
 */
export function NavLink({
  href,
  onNavigate,
  onClick,
  ...props
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; onNavigate: () => void }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (!isPlainClick(e)) return;
        e.preventDefault();
        onNavigate();
      }}
      {...props}
    />
  );
}
