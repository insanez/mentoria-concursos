import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, Moon, Sun } from 'lucide-react';
import { BrandLogo, BrandMark, BrandWordmark } from '@/components/shared/brand';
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
import { fetchSetupStatus, isLocalDevMode, setupFirstMentor } from '@/lib/api';
import { useMentoria } from '@/lib/mentoria-context';
import { useTheme } from '@/lib/theme';

export function LoginScreen() {
  const { signIn, error, clearError } = useMentoria();
  const { theme, toggleTheme } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    if (isLocalDevMode) return;
    let cancelled = false;
    fetchSetupStatus()
      .then((value) => {
        if (!cancelled) setNeedsSetup(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  if (needsSetup) {
    return <FirstAccessScreen onDone={signIn} />;
  }


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    clearError();
    if (!email.trim() || !password) {
      setLocalError(
        isLocalDevMode
          ? 'Informe usuário e senha.'
          : 'Informe e-mail e senha.',
      );
      return;
    }
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'Não foi possível entrar. Verifique usuário e senha.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const displayError = localError || error;

  return (
    <div className="brand-backdrop relative min-h-screen flex flex-col items-center justify-center p-4 overflow-hidden">
      <div className="brand-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="absolute top-4 right-4 z-10">
        <Button
          variant="outline"
          size="icon"
          onClick={toggleTheme}
          aria-label="Alternar tema"
        >
          {theme === 'dark' ? (
            <Sun className="h-4 w-4" />
          ) : (
            <Moon className="h-4 w-4" />
          )}
        </Button>
      </div>

      <div className="relative z-10 mb-6 flex flex-col items-center text-center">
        <BrandMark className="h-14 w-14" />
        <h1 className="mt-3">
          <BrandWordmark className="text-2xl" />
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Do Rank E ao Rank S: sua aprovação, uma meta por vez.
        </p>
      </div>

      <Card className="relative z-10 w-full max-w-sm shadow-sm">
        <CardHeader className="space-y-1">
          <CardTitle className="text-base">Entrar</CardTitle>
          <CardDescription>Acesso restrito ao mentor e ao aluno</CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {isLocalDevMode ? (
            <div className="rounded-md border border-border bg-muted/60 p-3 text-xs space-y-1.5">
              <p className="font-semibold">Modo de teste local ativo</p>
              <p className="text-muted-foreground">
                Dados persistidos localmente no navegador (servidor de desenvolvimento
                do Vite, sem o Worker):
              </p>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setEmail('admin');
                    setPassword('admin');
                  }}
                >
                  Mentor: admin / admin
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setEmail('aluno');
                    setPassword('aluno');
                  }}
                >
                  Aluno: aluno / aluno
                </Button>
              </div>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="login-email">
                {isLocalDevMode ? 'Usuário' : 'E-mail'}
              </Label>
              <Input
                id="login-email"
                type={isLocalDevMode ? 'text' : 'email'}
                autoComplete={isLocalDevMode ? 'username' : 'email'}
                placeholder={isLocalDevMode ? 'admin ou aluno' : 'seu@email.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={submitting}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="login-password">Senha</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={submitting}
              />
            </div>

            {displayError ? (
              <p className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
                {displayError}
              </p>
            ) : null}

            <Button
              type="submit"
              className="w-full"
              disabled={submitting}
            >
              <Lock className="h-3.5 w-3.5" />
              {submitting ? 'Entrando...' : 'Entrar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

/** Primeiro acesso: o dono cria a própria conta de mentor e define a senha. */
function FirstAccessScreen({
  onDone,
}: {
  onDone: (email: string, password: string) => Promise<void>;
}) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!fullName.trim() || !email.trim()) {
      setError('Informe seu nome e e-mail.');
      return;
    }
    if (password.length < 8) {
      setError('A senha precisa ter ao menos 8 caracteres.');
      return;
    }
    if (password !== confirm) {
      setError('As senhas não conferem.');
      return;
    }
    setSubmitting(true);
    try {
      await setupFirstMentor({ email: email.trim(), fullName: fullName.trim(), password });
      await onDone(email.trim(), password);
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
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <KeyRound className="h-4 w-4" />
            </div>
            <CardTitle className="text-base">Primeiro acesso</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Crie a sua conta de mentor. Esta tela só aparece uma vez e só aceita o
            e-mail autorizado na configuração do sistema.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="setup-name">Seu nome</Label>
              <Input id="setup-name" autoComplete="name" value={fullName} onChange={(e) => setFullName(e.target.value)} disabled={submitting} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="setup-email">E-mail</Label>
              <Input id="setup-email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={submitting} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="setup-password">Senha</Label>
              <Input id="setup-password" type="password" autoComplete="new-password" placeholder="Mín. 8 caracteres" value={password} onChange={(e) => setPassword(e.target.value)} disabled={submitting} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="setup-confirm">Confirmar senha</Label>
              <Input id="setup-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={submitting} />
            </div>
            {error ? (
              <p className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={submitting}>
              <KeyRound className="h-3.5 w-3.5" />
              {submitting ? 'Criando...' : 'Criar conta e entrar'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
