import React, { useCallback, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  FileText,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { SyllabusImportDialog } from '@/components/mentor/syllabus-import-dialog';
import {
  AccuracyBadge,
  ClickableLinks,
  LinksEditor,
  TopicStatusBadge,
} from '@/components/shared/status-badges';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatDateBr, type ParsedSubjectBlock } from '@/lib/domain';
import { useMentoria } from '@/lib/mentoria-context';
import type {
  ResourceLink,
  Subject,
  SubjectMetrics,
  Topic,
  TopicMetrics,
  TopicStatus,
} from '@/types/database';

interface OrderedTopicRow {
  topic: Topic;
  isSubtopic: boolean;
}

function getStatusSelectClasses(status: TopicStatus): string {
  if (status === 'estudado') {
    return 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
  }
  if (status === 'em_andamento') {
    return 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
  }
  return 'border-input bg-background text-foreground';
}

interface SubjectEditalCardProps {
  subject: Subject;
  metrics: SubjectMetrics | undefined;
  rows: OrderedTopicRow[];
  topicMetrics: Map<string, TopicMetrics>;
  lowThreshold: number;
  isMentor: boolean;
  isExpanded: boolean;
  onToggle: (subjectId: string) => void;
  onInlineStatusChange: (topicId: string, nextStatus: TopicStatus) => void;
  onCreateTopic: (subjectId: string, parentId: string | null) => void;
  onEditTopic: (topic: Topic) => void;
  onDeleteTopic: (topicId: string) => void;
  onEditSubject: (subjectId: string, name: string) => void;
  onDeleteSubject: (subjectId: string) => void;
}

const SubjectEditalCard = React.memo(function SubjectEditalCard({
  subject,
  metrics,
  rows,
  topicMetrics,
  lowThreshold,
  isMentor,
  isExpanded,
  onToggle,
  onInlineStatusChange,
  onCreateTopic,
  onEditTopic,
  onDeleteTopic,
  onEditSubject,
  onDeleteSubject,
}: SubjectEditalCardProps) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onToggle(subject.id)}
            aria-expanded={isExpanded}
            className="flex items-center gap-1.5 text-left font-semibold text-sm cursor-pointer"
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
            ) : (
              <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
            <span>{subject.name}</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {metrics?.studiedTopics ?? 0}/{metrics?.totalTopics ?? 0} estudados
              ({metrics?.completionPercent ?? 0}%)
            </Badge>
            {metrics && metrics.totalQuestions > 0 ? (
              <div className="flex items-center gap-1 text-xs">
                <span className="text-muted-foreground">
                  {metrics.totalQuestions} q
                </span>
                <AccuracyBadge
                  percent={metrics.accuracyPercent}
                  lowThreshold={lowThreshold}
                />
              </div>
            ) : null}

            {isMentor ? (
              <div className="flex items-center gap-1">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => onCreateTopic(subject.id, null)}
                >
                  <Plus className="h-3 w-3" />
                  Assunto
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7"
                  aria-label="Editar disciplina"
                  onClick={() => onEditSubject(subject.id, subject.name)}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-7 w-7 text-muted-foreground hover:text-destructive"
                  aria-label="Excluir disciplina"
                  onClick={() => onDeleteSubject(subject.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : null}
          </div>
        </div>
        <Progress value={metrics?.completionPercent ?? 0} className="mt-2" />
      </CardHeader>

      {isExpanded ? (
        <CardContent className="pt-0">
          {rows.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              Nenhum assunto cadastrado nesta disciplina.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Assunto</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Questões</TableHead>
                  <TableHead className="text-right">Acertos</TableHead>
                  <TableHead className="text-right">Erros</TableHead>
                  <TableHead className="text-right">Aproveit.</TableHead>
                  <TableHead className="text-right">Revisões</TableHead>
                  <TableHead className="text-right">Último estudo</TableHead>
                  {isMentor ? (
                    <TableHead className="text-right">Ações</TableHead>
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ topic, isSubtopic }) => {
                  const tm = topicMetrics.get(topic.id);
                  return (
                    <TableRow key={topic.id}>
                      <TableCell>
                        <div className={isSubtopic ? 'pl-5 space-y-1' : 'space-y-1'}>
                          <div className="font-medium text-xs sm:text-sm">
                            {isSubtopic ? '↳ ' : ''}
                            {topic.title}
                          </div>
                          <ClickableLinks links={topic.links} />
                          {topic.notes ? (
                            <p className="text-[11px] text-muted-foreground">
                              {topic.notes}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>

                      <TableCell>
                        {isMentor ? (
                          <select
                            aria-label={`Status de ${topic.title}`}
                            value={topic.status}
                            onChange={(e) =>
                              onInlineStatusChange(
                                topic.id,
                                e.target.value as TopicStatus,
                              )
                            }
                            className={`h-7 rounded-md border px-2 text-xs font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-ring ${getStatusSelectClasses(topic.status)}`}
                          >
                            <option value="nao_iniciado">Não iniciado</option>
                            <option value="em_andamento">Em andamento</option>
                            <option value="estudado">Estudado</option>
                          </select>
                        ) : (
                          <TopicStatusBadge status={topic.status} />
                        )}
                      </TableCell>

                      <TableCell className="text-right text-xs">
                        {tm?.totalQuestions ?? 0}
                      </TableCell>
                      <TableCell className="text-right text-xs text-emerald-600 dark:text-emerald-400">
                        {tm?.correctQuestions ?? 0}
                      </TableCell>
                      <TableCell className="text-right text-xs text-rose-600 dark:text-rose-400">
                        {tm?.wrongQuestions ?? 0}
                      </TableCell>
                      <TableCell className="text-right">
                        <AccuracyBadge
                          percent={tm?.accuracyPercent ?? null}
                          lowThreshold={lowThreshold}
                        />
                      </TableCell>
                      <TableCell className="text-right text-xs">
                        {tm?.revisions ?? 0}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {formatDateBr(tm?.lastStudiedAt)}
                      </TableCell>

                      {isMentor ? (
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            {!isSubtopic ? (
                              <Button
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7"
                                title="Adicionar subtópico"
                                aria-label="Adicionar subtópico"
                                onClick={() => onCreateTopic(subject.id, topic.id)}
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                            ) : null}
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7"
                              title="Editar assunto"
                              aria-label="Editar assunto"
                              onClick={() => onEditTopic(topic)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive"
                              title="Excluir assunto"
                              aria-label="Excluir assunto"
                              onClick={() => onDeleteTopic(topic.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      ) : null}
    </Card>
  );
});

export function EditalView({ isMentor }: { isMentor: boolean }) {
  const {
    activeStudent,
    activeStudentId,
    exams,
    settings,
    activeExam,
    subjects,
    topics,
    topicMetrics,
    subjectMetrics,
    overallSummary,
    assignStudentExam,
    createExam,
    updateExam,
    createSubject,
    updateSubject,
    deleteSubject,
    createTopic,
    updateTopic,
    deleteTopic,
    importSyllabus,
  } = useMentoria();

  // Disciplinas comecam recolhidas por padrao para abertura instantanea
  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(
    () => new Set(),
  );
  const [searchQuery, setSearchQuery] = useState('');

  // Exam dialog
  const [examDialogOpen, setExamDialogOpen] = useState(false);
  const [creatingNewExam, setCreatingNewExam] = useState(false);
  const [examName, setExamName] = useState('');
  const [examOrg, setExamOrg] = useState('');
  const [examDate, setExamDate] = useState('');

  // Paste syllabus dialog
  const [pasteDialogOpen, setPasteDialogOpen] = useState(false);

  // Subject dialog
  const [subjectDialogOpen, setSubjectDialogOpen] = useState(false);
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null);
  const [subjectName, setSubjectName] = useState('');

  // Topic dialog
  const [topicDialogOpen, setTopicDialogOpen] = useState(false);
  const [editingTopic, setEditingTopic] = useState<Topic | null>(null);
  const [topicSubjectId, setTopicSubjectId] = useState<string>('');
  const [topicParentId, setTopicParentId] = useState<string | null>(null);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicStatus, setTopicStatus] = useState<TopicStatus>('nao_iniciado');
  const [topicManualRev, setTopicManualRev] = useState('0');
  const [topicManualDate, setTopicManualDate] = useState('');
  const [topicLinks, setTopicLinks] = useState<ResourceLink[]>([]);
  const [topicNotes, setTopicNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Pre-agrupa e ordena assuntos/subtopicos por disciplina
  const orderedRowsBySubject = useMemo(() => {
    const map = new Map<string, OrderedTopicRow[]>();
    const topicsBySubject = new Map<string, Topic[]>();
    for (const t of topics) {
      const list = topicsBySubject.get(t.subject_id) ?? [];
      list.push(t);
      topicsBySubject.set(t.subject_id, list);
    }

    for (const subj of subjects) {
      const subjTopics = topicsBySubject.get(subj.id) ?? [];
      const roots = subjTopics.filter((t) => !t.parent_id);
      const childrenMap = new Map<string, Topic[]>();
      for (const t of subjTopics) {
        if (!t.parent_id) continue;
        const arr = childrenMap.get(t.parent_id) ?? [];
        arr.push(t);
        childrenMap.set(t.parent_id, arr);
      }

      const ordered: OrderedTopicRow[] = [];
      for (const root of roots) {
        ordered.push({ topic: root, isSubtopic: false });
        const children = childrenMap.get(root.id) ?? [];
        for (const child of children) {
          ordered.push({ topic: child, isSubtopic: true });
        }
      }
      map.set(subj.id, ordered);
    }
    return map;
  }, [subjects, topics]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredSubjects = useMemo(() => {
    if (!normalizedQuery) {
      return subjects.map((subject) => ({
        subject,
        rows: orderedRowsBySubject.get(subject.id) ?? [],
      }));
    }

    const result: { subject: Subject; rows: OrderedTopicRow[] }[] = [];
    for (const subject of subjects) {
      const allRows = orderedRowsBySubject.get(subject.id) ?? [];
      const subjectMatches = subject.name
        .toLowerCase()
        .includes(normalizedQuery);
      if (subjectMatches) {
        result.push({ subject, rows: allRows });
        continue;
      }
      const matchingTopics = allRows.filter((r) =>
        r.topic.title.toLowerCase().includes(normalizedQuery),
      );
      if (matchingTopics.length > 0) {
        result.push({ subject, rows: matchingTopics });
      }
    }
    return result;
  }, [subjects, orderedRowsBySubject, normalizedQuery]);

  const allExpanded =
    subjects.length > 0 &&
    subjects.every((s) => expandedSubjects.has(s.id));

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedSubjects(new Set());
    } else {
      setExpandedSubjects(new Set(subjects.map((s) => s.id)));
    }
  };

  const toggleExpand = useCallback((subjectId: string) => {
    setExpandedSubjects((prev) => {
      const next = new Set(prev);
      if (next.has(subjectId)) next.delete(subjectId);
      else next.add(subjectId);
      return next;
    });
  }, []);

  const openExamDialog = (createNew = false) => {
    setCreatingNewExam(createNew);
    if (createNew || !activeExam) {
      setExamName('');
      setExamOrg('');
      setExamDate('');
    } else {
      setExamName(activeExam.name);
      setExamOrg(activeExam.organization);
      setExamDate(activeExam.exam_date ?? '');
    }
    setExamDialogOpen(true);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examName.trim()) return;
    setSaving(true);
    try {
      if (activeExam && !creatingNewExam) {
        await updateExam(activeExam.id, {
          name: examName.trim(),
          organization: examOrg.trim(),
          exam_date: examDate || null,
        });
      } else {
        const created = await createExam({
          name: examName.trim(),
          organization: examOrg.trim(),
          exam_date: examDate || null,
        });
        if (activeStudentId) {
          await assignStudentExam(activeStudentId, created.id);
        }
      }
      setExamDialogOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleImportSyllabus = async (blocks: ParsedSubjectBlock[]) => {
    if (!activeExam || blocks.length === 0) return;
    await importSyllabus(activeExam.id, blocks);
  };

  const openSubjectDialog = useCallback((id: string | null, name = '') => {
    setEditingSubjectId(id);
    setSubjectName(name);
    setSubjectDialogOpen(true);
  }, []);

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectName.trim() || !activeExam) return;
    setSaving(true);
    try {
      if (editingSubjectId) {
        await updateSubject(editingSubjectId, subjectName.trim());
      } else {
        await createSubject(activeExam.id, subjectName.trim(), subjects.length);
      }
      setSubjectDialogOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const openCreateTopic = useCallback(
    (subjectId: string, parentId: string | null = null) => {
      setExpandedSubjects((prev) => new Set(prev).add(subjectId));
      setEditingTopic(null);
      setTopicSubjectId(subjectId);
      setTopicParentId(parentId);
      setTopicTitle('');
      setTopicStatus('nao_iniciado');
      setTopicManualRev('0');
      setTopicManualDate('');
      setTopicLinks([]);
      setTopicNotes('');
      setTopicDialogOpen(true);
    },
    [],
  );

  const openEditTopic = useCallback((topic: Topic) => {
    setEditingTopic(topic);
    setTopicSubjectId(topic.subject_id);
    setTopicParentId(topic.parent_id);
    setTopicTitle(topic.title);
    setTopicStatus(topic.status);
    setTopicManualRev(String(topic.manual_revisions || 0));
    setTopicManualDate(topic.manual_last_studied_at ?? '');
    setTopicLinks(topic.links ?? []);
    setTopicNotes(topic.notes ?? '');
    setTopicDialogOpen(true);
  }, []);

  const handleSaveTopic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topicTitle.trim()) return;
    const cleanLinks = topicLinks.filter((l) => l.url.trim().length > 0);
    setSaving(true);
    try {
      if (editingTopic) {
        await updateTopic(editingTopic.id, {
          title: topicTitle.trim(),
          status: topicStatus,
          manual_revisions: Math.max(
            0,
            Number.parseInt(topicManualRev || '0', 10) || 0,
          ),
          manual_last_studied_at: topicManualDate || null,
          links: cleanLinks,
          notes: topicNotes.trim(),
        });
      } else {
        const siblingCount = topics.filter(
          (t) =>
            t.subject_id === topicSubjectId && t.parent_id === topicParentId,
        ).length;
        await createTopic({
          subject_id: topicSubjectId,
          parent_id: topicParentId,
          title: topicTitle.trim(),
          status: topicStatus,
          manual_revisions: Math.max(
            0,
            Number.parseInt(topicManualRev || '0', 10) || 0,
          ),
          manual_last_studied_at: topicManualDate || null,
          links: cleanLinks,
          notes: topicNotes.trim(),
          sort_order: siblingCount,
        });
      }
      setTopicDialogOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleInlineStatusChange = useCallback(
    (topicId: string, nextStatus: TopicStatus) => {
      void updateTopic(topicId, { status: nextStatus });
    },
    [updateTopic],
  );

  const handleDeleteSubject = useCallback(
    (subjectId: string) => {
      void deleteSubject(subjectId);
    },
    [deleteSubject],
  );

  const handleDeleteTopic = useCallback(
    (topicId: string) => {
      void deleteTopic(topicId);
    },
    [deleteTopic],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">
            {isMentor ? 'Edital verticalizado' : 'Meu edital'}
          </h1>
          <p className="text-xs text-muted-foreground">
            {activeExam
              ? `${activeExam.name}${activeExam.organization ? ` • ${activeExam.organization}` : ''}${activeExam.exam_date ? ` • Prova: ${formatDateBr(activeExam.exam_date)}` : ''}`
              : 'Nenhum concurso cadastrado ainda'}
          </p>
        </div>

        {isMentor ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {exams.length > 0 && activeStudentId ? (
              <Select
                value={activeExam?.id ?? ''}
                onValueChange={(v) => void assignStudentExam(activeStudentId, v)}
              >
                <SelectTrigger className="h-8 w-[180px] text-xs">
                  <SelectValue placeholder="Vincular concurso" />
                </SelectTrigger>
                <SelectContent>
                  {exams.map((ex) => (
                    <SelectItem key={ex.id} value={ex.id}>
                      {ex.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : null}
            {activeExam ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => openExamDialog(false)}
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar concurso
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => openExamDialog(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Novo concurso
            </Button>
            {activeExam ? (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPasteDialogOpen(true)}
                >
                  <FileText className="h-3.5 w-3.5" />
                  Colar edital em texto
                </Button>
                <Button
                  size="sm"
                  onClick={() => openSubjectDialog(null, '')}
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  Nova disciplina
                </Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Progresso geral do edital */}
      <Card>
        <CardContent className="p-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium">Progresso geral do edital</span>
            <span className="font-semibold">
              {overallSummary.studiedLeafTopics} /{' '}
              {overallSummary.totalLeafTopics} assuntos estudados (
              {overallSummary.editalPercent.toFixed(
                overallSummary.editalPercent % 1 === 0 ? 0 : 1,
              ).replace('.', ',')}
              %)
            </span>
          </div>
          <Progress value={overallSummary.editalPercent} />
        </CardContent>
      </Card>

      {!activeExam ? (
        <Card>
          <CardContent className="p-6 text-center space-y-2">
            <p className="text-sm font-medium">
              Nenhum concurso cadastrado ainda.
            </p>
            <p className="text-xs text-muted-foreground">
              {isMentor
                ? 'Crie o concurso escolhido e adicione ou cole o conteúdo programático.'
                : 'Aguarde o mentor cadastrar o concurso e o edital verticalizado.'}
            </p>
            {isMentor ? (
              <Button size="sm" onClick={() => openExamDialog(true)}>
                Cadastrar concurso
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : subjects.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center space-y-2">
            <p className="text-sm font-medium">Edital vazio</p>
            <p className="text-xs text-muted-foreground">
              {isMentor
                ? 'Adicione disciplinas manualmente ou cole o conteúdo programático em texto.'
                : 'O mentor ainda não cadastrou as disciplinas deste edital.'}
            </p>
            {isMentor ? (
              <div className="flex justify-center gap-2 pt-1">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setPasteDialogOpen(true)}
                >
                  Colar edital em texto
                </Button>
                <Button size="sm" onClick={() => openSubjectDialog(null, '')}>
                  Adicionar disciplina
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {/* Barra de busca e expandir/recolher */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                placeholder="Buscar disciplina ou assunto..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground">
                {subjects.length} disciplina(s)
              </span>
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={toggleExpandAll}
              >
                {allExpanded ? (
                  <>
                    <ChevronsDownUp className="h-3.5 w-3.5" />
                    Recolher todas
                  </>
                ) : (
                  <>
                    <ChevronsUpDown className="h-3.5 w-3.5" />
                    Expandir todas
                  </>
                )}
              </Button>
            </div>
          </div>

          {filteredSubjects.length === 0 ? (
            <Card>
              <CardContent className="p-6 text-center text-xs text-muted-foreground">
                Nenhuma disciplina ou assunto encontrado para “{searchQuery}”.
              </CardContent>
            </Card>
          ) : (
            filteredSubjects.map(({ subject, rows }) => (
              <SubjectEditalCard
                key={subject.id}
                subject={subject}
                metrics={subjectMetrics.get(subject.id)}
                rows={rows}
                topicMetrics={topicMetrics}
                lowThreshold={settings.low_accuracy_threshold}
                isMentor={isMentor}
                isExpanded={
                  Boolean(normalizedQuery) || expandedSubjects.has(subject.id)
                }
                onToggle={toggleExpand}
                onInlineStatusChange={handleInlineStatusChange}
                onCreateTopic={openCreateTopic}
                onEditTopic={openEditTopic}
                onDeleteTopic={handleDeleteTopic}
                onEditSubject={openSubjectDialog}
                onDeleteSubject={handleDeleteSubject}
              />
            ))
          )}
        </div>
      )}

      {/* Dialog: Concurso */}
      <Dialog open={examDialogOpen} onOpenChange={setExamDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {activeExam && !creatingNewExam
                ? 'Editar concurso'
                : 'Cadastrar concurso'}
            </DialogTitle>
            <DialogDescription>
              {activeStudent
                ? `Concurso vinculado a ${activeStudent.full_name}.`
                : 'Defina o concurso alvo da preparação.'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveExam} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="exam-name">Nome do concurso / cargo</Label>
              <Input
                id="exam-name"
                required
                placeholder="Ex.: Polícia Federal — Agente"
                value={examName}
                onChange={(e) => setExamName(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="exam-org">Banca (opcional)</Label>
              <Input
                id="exam-org"
                placeholder="Ex.: Cebraspe"
                value={examOrg}
                onChange={(e) => setExamOrg(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="exam-date">Data prevista da prova (opcional)</Label>
              <Input
                id="exam-date"
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setExamDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Colar edital em texto (Heuristica + Edicao + IA opcional) */}
      <SyllabusImportDialog
        open={pasteDialogOpen}
        onOpenChange={setPasteDialogOpen}
        onImport={handleImportSyllabus}
      />

      {/* Dialog: Disciplina */}
      <Dialog open={subjectDialogOpen} onOpenChange={setSubjectDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {editingSubjectId ? 'Editar disciplina' : 'Nova disciplina'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveSubject} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="subject-name">Nome da disciplina</Label>
              <Input
                id="subject-name"
                required
                placeholder="Ex.: Direito Penal"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setSubjectDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog: Assunto / Subtopico */}
      <Dialog open={topicDialogOpen} onOpenChange={setTopicDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingTopic
                ? 'Editar assunto'
                : topicParentId
                  ? 'Novo subtópico'
                  : 'Novo assunto'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTopic} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="topic-title">Título</Label>
              <Input
                id="topic-title"
                required
                placeholder="Ex.: Teoria do crime"
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <Label>Status</Label>
                <Select
                  value={topicStatus}
                  onValueChange={(v) => setTopicStatus(v as TopicStatus)}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="nao_iniciado">Não iniciado</SelectItem>
                    <SelectItem value="em_andamento">Em andamento</SelectItem>
                    <SelectItem value="estudado">Estudado</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="topic-rev">Revisões prévias</Label>
                <Input
                  id="topic-rev"
                  type="number"
                  min={0}
                  value={topicManualRev}
                  onChange={(e) => setTopicManualRev(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="topic-last-date">Último estudo prévio</Label>
                <Input
                  id="topic-last-date"
                  type="date"
                  value={topicManualDate}
                  onChange={(e) => setTopicManualDate(e.target.value)}
                />
              </div>
            </div>

            <LinksEditor links={topicLinks} onChange={setTopicLinks} />

            <div className="space-y-1">
              <Label htmlFor="topic-notes">Anotações (opcional)</Label>
              <Textarea
                id="topic-notes"
                rows={2}
                placeholder="Observações permanentes sobre este assunto..."
                value={topicNotes}
                onChange={(e) => setTopicNotes(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTopicDialogOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Salvando...' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
