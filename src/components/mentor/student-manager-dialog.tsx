import React, { useState } from 'react';
import { UserPlus, Users } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { isLocalDevMode } from '@/lib/api';
import { InvitePanel } from './invite-panel';
import { useMentoria } from '@/lib/mentoria-context';

export function StudentManagerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const {
    students,
    plans,
    exams,
    activeStudentId,
    setActiveStudentId,
    createStudent,
    assignStudentExam,
  } = useMentoria();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [examId, setExamId] = useState<string>(exams[0]?.id ?? 'none');
  const [copyFromId, setCopyFromId] = useState<string>('none');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const planByStudentId = new Map(plans.map((p) => [p.student_id, p]));

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!fullName.trim() || !email.trim() || !password) {
      setFormError('Preencha nome, usuário/e-mail e senha.');
      return;
    }
    setSaving(true);
    try {
      await createStudent({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        examId: examId === 'none' ? null : examId,
        copyGoalsFromStudentId: copyFromId === 'none' ? null : copyFromId,
      });
      setFullName('');
      setEmail('');
      setPassword('');
      setCopyFromId('none');
      onOpenChange(false);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Erro ao cadastrar aluno.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-1.5">
            <Users className="h-4 w-4" />
            Gerenciar alunos
          </DialogTitle>
          <DialogDescription>
            Convide novos alunos ou altere o concurso vinculado a cada um.
          </DialogDescription>
        </DialogHeader>

        {/* Lista de alunos existentes */}
        {students.length > 0 ? (
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Alunos cadastrados ({students.length})
            </p>
            <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
              {students.map((st) => {
                const plan = planByStudentId.get(st.id);
                const isSelected = st.id === activeStudentId;
                return (
                  <div
                    key={st.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold truncate">
                          {st.full_name}
                        </span>
                        {isSelected ? <Badge variant="default">Ativo</Badge> : null}
                      </div>
                      {st.email ? (
                        <p className="text-[11px] text-muted-foreground truncate">
                          {st.email}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Select
                        value={plan?.exam_id ?? 'none'}
                        onValueChange={(v) =>
                          void assignStudentExam(st.id, v === 'none' ? null : v)
                        }
                      >
                        <SelectTrigger className="h-7 w-[160px] text-xs">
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

                      {!isSelected ? (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setActiveStudentId(st.id);
                            onOpenChange(false);
                          }}
                        >
                          Selecionar
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Produção: o aluno entra por convite e cria a própria senha. */}
        {!isLocalDevMode ? (
          <>
            <InvitePanel />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Fechar
              </Button>
            </DialogFooter>
          </>
        ) : (
        /* Modo de teste local: cadastro direto com senha */
        <form
          onSubmit={handleCreate}
          className="space-y-3 border-t border-border pt-3"
        >
          <p className="text-xs font-semibold flex items-center gap-1.5">
            <UserPlus className="h-3.5 w-3.5" />
            Adicionar novo aluno
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="new-student-name">Nome completo</Label>
              <Input
                id="new-student-name"
                required
                placeholder="Ex.: João Silva"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="new-student-email">
                {isLocalDevMode ? 'Usuário ou e-mail' : 'E-mail'}
              </Label>
              <Input
                id="new-student-email"
                type={isLocalDevMode ? 'text' : 'email'}
                required
                placeholder={isLocalDevMode ? 'joao' : 'joao@email.com'}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <Label htmlFor="new-student-pass">Senha inicial</Label>
              <Input
                id="new-student-pass"
                type="password"
                required
                placeholder="Mín. 4 caracteres"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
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

          {formError ? (
            <p className="text-xs text-rose-600 dark:text-rose-400">
              {formError}
            </p>
          ) : null}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Fechar
            </Button>
            <Button type="submit" disabled={saving}>
              <UserPlus className="h-3.5 w-3.5" />
              {saving ? 'Cadastrando...' : 'Cadastrar aluno'}
            </Button>
          </DialogFooter>
        </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
