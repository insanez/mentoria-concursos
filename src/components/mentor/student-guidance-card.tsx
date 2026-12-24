import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMentoria } from '@/lib/mentoria-context';

/** Orientação geral e limite do alerta de acerto do aluno ativo. */
export function StudentGuidanceCard() {
  const { settings, updateSettings } = useMentoria();
  const [guidance, setGuidance] = useState(settings.general_guidance);
  const [lowThreshold, setLowThreshold] = useState(String(settings.low_accuracy_threshold));
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  // Só quando o que está salvo muda: recarregar os dados não apaga o que está sendo digitado.
  useEffect(() => setGuidance(settings.general_guidance), [settings.general_guidance]);
  useEffect(() => setLowThreshold(String(settings.low_accuracy_threshold)), [settings.low_accuracy_threshold]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedFlag(false);
    try {
      await updateSettings({
        general_guidance: guidance.trim(),
        low_accuracy_threshold: Math.min(100, Math.max(0, Number.parseInt(lowThreshold || '65', 10) || 65)),
      });
      setSavedFlag(true);
    } catch {
      // O erro aparece no aviso do topo da página.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Orientação geral</CardTitle>
        <CardDescription>O aluno vê este texto no topo do plano semanal.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3" onSubmit={save}>
          <Textarea rows={3} value={guidance} onChange={(e) => setGuidance(e.target.value)} aria-label="Orientação geral" />
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label htmlFor="low-threshold">Alerta de aproveitamento abaixo de (%)</Label>
              <Input id="low-threshold" className="w-24" inputMode="numeric" value={lowThreshold} onChange={(e) => setLowThreshold(e.target.value)} />
            </div>
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar'}
            </Button>
            {savedFlag ? <span className="text-xs text-emerald-600">Salvo.</span> : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
