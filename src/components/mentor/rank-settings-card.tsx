import { useState } from 'react';
import { RotateCcw, Save } from 'lucide-react';
import { RankBadge } from '@/components/shared/rank-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useMentoria } from '@/lib/mentoria-context';
import {
  DEFAULT_RANK_SETTINGS,
  EDITABLE_RANKS,
  normalizeRankSettings,
  type EditableRank,
  type RankCriteria,
  type RankSettings,
} from '@/lib/rank';

type CriteriaField = keyof RankCriteria;
type Form = {
  windowDays: string;
  graceDays: string;
  subjectMinQuestions: string;
  streakDailyMin: string;
  criteria: Record<EditableRank, Record<CriteriaField, string>>;
};

const COLUMNS: { field: CriteriaField; label: string; hint: string }[] = [
  { field: 'minQuestions', label: 'Questões', hint: 'no período' },
  { field: 'minAccuracy', label: '% acerto', hint: 'geral' },
  { field: 'minGoals', label: '% metas', hint: '0 = não exige' },
  { field: 'minSubjectAccuracy', label: '% por matéria', hint: '0 = não exige' },
];

function toForm(s: RankSettings): Form {
  const criteria = {} as Form['criteria'];
  for (const r of EDITABLE_RANKS) {
    const c = s.criteria[r];
    criteria[r] = {
      minQuestions: String(c.minQuestions),
      minAccuracy: String(c.minAccuracy),
      minGoals: String(c.minGoals),
      minSubjectAccuracy: String(c.minSubjectAccuracy),
    };
  }
  return {
    windowDays: String(s.windowDays),
    graceDays: String(s.graceDays),
    subjectMinQuestions: String(s.subjectMinQuestions),
    streakDailyMin: String(s.streakDailyMin),
    criteria,
  };
}

function fromForm(f: Form): unknown {
  const n = (v: string) => (v.trim() === '' ? NaN : Number(v.replace(/\./g, '').replace(',', '.')));
  const criteria: Record<string, Record<string, number>> = {};
  for (const r of EDITABLE_RANKS) {
    criteria[r] = Object.fromEntries(Object.entries(f.criteria[r]).map(([k, v]) => [k, n(v)]));
  }
  return {
    windowDays: n(f.windowDays),
    graceDays: n(f.graceDays),
    subjectMinQuestions: n(f.subjectMinQuestions),
    streakDailyMin: n(f.streakDailyMin),
    criteria,
  };
}

/** Critérios dos ranks E→S, iguais para todos os alunos. */
export function RankSettingsCard() {
  const { rankSettings, updateRankSettings } = useMentoria();
  const [form, setForm] = useState<Form>(() => toForm(rankSettings));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Recarrega o formulário quando os critérios salvos mudam.
  const [synced, setSynced] = useState(rankSettings);
  if (synced !== rankSettings) {
    setSynced(rankSettings);
    setForm(toForm(rankSettings));
  }

  const setCrit = (r: EditableRank, field: CriteriaField, value: string) =>
    setForm((f) => ({ ...f, criteria: { ...f.criteria, [r]: { ...f.criteria[r], [field]: value } } }));

  const save = async (source: unknown) => {
    setMessage(null);
    let parsed: RankSettings;
    try {
      parsed = normalizeRankSettings(source);
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Confira os números.' });
      return;
    }
    setSaving(true);
    try {
      await updateRankSettings(parsed);
      setMessage({ ok: true, text: 'Salvo. Os ranks de todos os alunos já usam os novos números.' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm">Critérios dos ranks</CardTitle>
        <CardDescription>
          Valem para todos os alunos. O aluno sobe quando bate todos os números do rank e cai um nível
          depois de ficar abaixo pelo tempo definido abaixo. O rank E é o ponto de partida.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save(fromForm(form));
          }}
        >
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="w-10 sm:w-14 pb-1.5 pr-1 font-medium">Rank</th>
                  {COLUMNS.map((c) => (
                    <th key={c.field} className="pb-1.5 px-1 align-bottom font-medium leading-tight">
                      {c.label}
                      <span className="block text-[10px] font-normal">{c.hint}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {EDITABLE_RANKS.map((r) => (
                  <tr key={r} className="border-t border-border">
                    <td className="py-1.5 pr-1">
                      <RankBadge rank={r} size={32} />
                    </td>
                    {COLUMNS.map((c) => (
                      <td key={c.field} className="py-1.5 px-1">
                        <Input
                          inputMode="numeric"
                          className="h-8 px-2 text-xs"
                          aria-label={`Rank ${r}, ${c.label}`}
                          value={form.criteria[r][c.field]}
                          onChange={(e) => setCrit(r, c.field, e.target.value)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="rank-window">Período medido (dias)</Label>
              <Input id="rank-window" inputMode="numeric" value={form.windowDays} onChange={(e) => setForm({ ...form, windowDays: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rank-grace">Dias abaixo até cair um nível</Label>
              <Input id="rank-grace" inputMode="numeric" value={form.graceDays} onChange={(e) => setForm({ ...form, graceDays: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rank-subj">Questões mínimas para a matéria contar</Label>
              <Input id="rank-subj" inputMode="numeric" value={form.subjectMinQuestions} onChange={(e) => setForm({ ...form, subjectMinQuestions: e.target.value })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rank-streak">Questões no dia para contar os dias seguidos</Label>
              <Input id="rank-streak" inputMode="numeric" value={form.streakDailyMin} onChange={(e) => setForm({ ...form, streakDailyMin: e.target.value })} />
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground">
            "% metas" é a parte das metas do aluno já concluídas. "% por matéria" exige que nenhuma matéria fique abaixo desse acerto.
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={saving}>
              <Save className="h-3.5 w-3.5" />
              {saving ? 'Salvando...' : 'Salvar critérios'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={saving}
              onClick={() => {
                if (window.confirm('Voltar todos os critérios para os números originais?')) {
                  void save(DEFAULT_RANK_SETTINGS);
                }
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Voltar ao padrão
            </Button>
            {message ? (
              <span className={message.ok ? 'text-xs text-emerald-600' : 'text-xs text-rose-600'}>{message.text}</span>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
