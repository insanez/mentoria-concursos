import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** Horas e minutos como digitados. */
export interface DurationText {
  h: string;
  m: string;
}

/** Minutos → campos de horas e minutos (vazios quando não há tempo). */
export function splitMinutes(total: number | null | undefined): DurationText {
  return total ? { h: String(Math.floor(total / 60)), m: String(total % 60) } : { h: '', m: '' };
}

/** Campos → minutos; null = não informado, undefined = inválido. */
export function durationMinutes({ h, m }: DurationText): number | null | undefined {
  const [hours, minutes] = [h, m].map((v) => (v.trim() === '' ? 0 : Number(v)));
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours < 0 || minutes < 0) return undefined;
  const total = hours * 60 + minutes;
  if (total > 1440) return undefined;
  return total > 0 ? total : null;
}

/** Tempo gasto numa atividade, em horas e minutos. */
export function DurationField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: DurationText;
  onChange: (value: DurationText) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Input id={id} className="w-16 text-foreground" inputMode="numeric" placeholder="0" aria-label="Horas" value={value.h} onChange={(e) => onChange({ ...value, h: e.target.value })} />
        h
        <Input className="w-16 text-foreground" inputMode="numeric" placeholder="0" aria-label="Minutos" value={value.m} onChange={(e) => onChange({ ...value, m: e.target.value })} />
        min
      </div>
    </div>
  );
}
