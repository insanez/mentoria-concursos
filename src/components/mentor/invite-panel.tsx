import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, Link2, MessageCircle, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { inviteLink, invitesApi, type InviteSummary } from '@/lib/api';
import { formatDateBr } from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';

const STATUS_LABEL: Record<InviteSummary['status'], string> = {
  pendente: 'Aguardando',
  usado: 'Conta criada',
  expirado: 'Expirado',
  cancelado: 'Cancelado',
};

/**
 * Convite de aluno: o mentor gera um link de uso único (válido por 7 dias) e
 * envia ao aluno, que cria a própria conta e senha.
 */
export function InvitePanel() {
  const { students, exams, refreshData } = useMentoria();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [examId, setExamId] = useState<string>(exams[0]?.id ?? 'none');
  const [copyFromId, setCopyFromId] = useState<string>('none');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [invites, setInvites] = useState<InviteSummary[]>([]);

  const examName = (id: string | null) =>
    exams.find((e) => e.id === id)?.name ?? 'Sem concurso';

  const loadInvites = useCallback(async () => {
    try {
      setInvites(await invitesApi.list());
    } catch {
      // A lista é só informativa; erros aparecem ao gerar/cancelar.
    }
  }, []);

  useEffect(() => {
    void loadInvites();
  }, [loadInvites]);

  const handleGenerate = async () => {
    setError(null);
    setCopied(false);
    setGenerating(true);
    try {
      const { token } = await invitesApi.create({
        examId: examId === 'none' ? null : examId,
        fullName: fullName.trim() || null,
        email: email.trim() || null,
        copyGoalsFromStudentId: copyFromId === 'none' ? null : copyFromId,
      });
      setLink(inviteLink(token));
      setFullName('');
      setEmail('');
      await loadInvites();
      // Atualiza a lista de alunos quando alguém aceitar depois.
      void refreshData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar convite.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const whatsappHref = link
    ? `https://wa.me/?text=${encodeURIComponent(
        `Olá! Este é o seu convite para a mentoria. Crie a sua conta por este link (vale por 7 dias): ${link}`,
      )}`
    : '#';

  const handleRevoke = async (id: string) => {
    setError(null);
    try {
      await invitesApi.revoke(id);
      await loadInvites();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao cancelar convite.');
    }
  };

  const visibleInvites = invites.filter((i) => i.status !== 'cancelado').slice(0, 8);

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <p className="text-xs font-semibold flex items-center gap-1.5">
        <Link2 className="h-3.5 w-3.5" />
        Convidar aluno
      </p>
      <p className="text-[11px] text-muted-foreground">
        Gere um link e envie para o aluno. Ele cria a própria conta e senha. O
        link vale por 7 dias e só pode ser usado uma vez.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <Label htmlFor="invite-name">Nome (opcional)</Label>
          <Input
            id="invite-name"
            placeholder="Ex.: João Silva"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="invite-email">E-mail (opcional)</Label>
          <Input
            id="invite-email"
            type="email"
            placeholder="Só este e-mail poderá usar"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label>Concurso</Label>
          <Select value={examId} onValueChange={setExamId}>
            <SelectTrigger>
              <SelectValue placeholder="Sem concurso" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem concurso</SelectItem>
              {exams.map((ex) => (
                <SelectItem key={ex.id} value={ex.id}>
                  {ex.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Copiar metas de (opc.)</Label>
          <Select value={copyFromId} onValueChange={setCopyFromId}>
            <SelectTrigger>
              <SelectValue placeholder="Não copiar" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Não copiar</SelectItem>
              {students.map((st) => (
                <SelectItem key={st.id} value={st.id}>
                  {st.full_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <Button type="button" onClick={() => void handleGenerate()} disabled={generating}>
        <Link2 className="h-3.5 w-3.5" />
        {generating ? 'Gerando...' : 'Gerar link de convite'}
      </Button>

      {link ? (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 p-2.5 space-y-2 dark:border-emerald-900 dark:bg-emerald-950/50">
          <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
            Link pronto. Copie e envie ao aluno (ele não aparece de novo depois).
          </p>
          <Input readOnly value={link} onFocus={(e) => e.currentTarget.select()} className="text-xs" />
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" size="xs" variant="outline" onClick={() => void handleCopy()}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copiado' : 'Copiar link'}
            </Button>
            <Button type="button" size="xs" variant="outline" asChild>
              <a href={whatsappHref} target="_blank" rel="noreferrer">
                <MessageCircle className="h-3.5 w-3.5" />
                Enviar no WhatsApp
              </a>
            </Button>
          </div>
        </div>
      ) : null}

      {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : null}

      {visibleInvites.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">
            Convites recentes
          </p>
          {visibleInvites.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border px-2 py-1.5 text-xs"
            >
              <div className="min-w-0">
                <span className="font-medium">{inv.full_name || inv.email || 'Convite sem nome'}</span>
                <span className="text-muted-foreground">
                  {' '}
                  · {examName(inv.exam_id)} · até {formatDateBr(inv.expires_at.slice(0, 10))}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <Badge variant={inv.status === 'usado' ? 'default' : 'outline'}>
                  {STATUS_LABEL[inv.status]}
                </Badge>
                {inv.status === 'pendente' ? (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() => void handleRevoke(inv.id)}
                    aria-label="Cancelar convite"
                  >
                    <X className="h-3.5 w-3.5" />
                    Cancelar
                  </Button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
