import React, { useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { BrandLogo } from '@/components/shared/brand';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { acceptInvite, fetchInvite, type InvitePublicInfo } from '@/lib/api';

const MIN_PASSWORD = 4;

/** Rota /convite/<token>: o aluno cria a própria conta a partir do convite. */
export function InviteAcceptScreen({ token }: { token: string }) {
  const [invite, setInvite] = useState<InvitePublicInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetchInvite(token)
      .then((info) => {
        if (cancelled) return;
        setInvite(info);
        setFullName(info.fullName ?? '');
        setEmail(info.email ?? '');
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Convite inválido.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !email.trim()) {
      setError('Informe seu nome e e-mail.');
      return;
    }
    if (password.length < MIN_PASSWORD) {
      setError(`A senha precisa ter ao menos ${MIN_PASSWORD} caracteres.`);
      return;
    }
    if (password !== confirm) {
      setError('As senhas não conferem.');
      return;
    }
    setSubmitting(true);
    try {
      await acceptInvite(token, { fullName: fullName.trim(), email: email.trim(), password });
      // A sessão já foi criada pelo servidor: vai direto para o painel do aluno.
      window.location.replace('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a conta.');
      setSubmitting(false);
    }
  };

  return (
    <div className="brand-backdrop relative min-h-screen flex flex-col items-center justify-center p-4 overflow-hidden">
      <div className="brand-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <BrandLogo size="lg" className="relative z-10 mb-6" />
      <Card className="relative z-10 w-full max-w-sm shadow-sm">
        <CardHeader className="space-y-1.5">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-primary" />
            <CardTitle className="text-base">Convite para a mentoria</CardTitle>
          </div>
          {invite ? (
            <CardDescription className="text-xs">
              {invite.mentorName ? `${invite.mentorName} convidou você` : 'Você foi convidado'}
              {invite.examName ? ` para a preparação de ${invite.examName}` : ''}. Crie sua
              conta para começar.
            </CardDescription>
          ) : null}
        </CardHeader>
        <CardContent>
          {loadError ? (
            <div className="space-y-3">
              <p className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
                {loadError}
              </p>
              <Button type="button" variant="outline" className="w-full" onClick={() => window.location.replace('/')}>
                Ir para o login
              </Button>
            </div>
          ) : !invite ? (
            <p className="text-xs text-muted-foreground">Carregando convite...</p>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="invite-accept-name">Seu nome</Label>
                <Input id="invite-accept-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={submitting} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="invite-accept-email">E-mail (usado para entrar)</Label>
                <Input
                  id="invite-accept-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={submitting || Boolean(invite.email)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="invite-accept-password">Crie uma senha</Label>
                <Input
                  id="invite-accept-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder={`Mín. ${MIN_PASSWORD} caracteres`}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="invite-accept-confirm">Repita a senha</Label>
                <Input
                  id="invite-accept-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  disabled={submitting}
                />
              </div>
              {error ? (
                <p className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
                  {error}
                </p>
              ) : null}
              <Button type="submit" className="w-full" disabled={submitting}>
                <UserPlus className="h-3.5 w-3.5" />
                {submitting ? 'Criando conta...' : 'Criar conta e entrar'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
