import { useState } from 'react';
import {
  ArrowUp,
  CornerDownRight,
  Merge,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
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
import { Input, Textarea } from '@/components/ui/input';
import { parseSyllabusText, type ParsedSubjectBlock } from '@/lib/domain';
import { parseSyllabusWithAi } from '@/lib/syllabus-ai';

interface SyllabusImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (blocks: ParsedSubjectBlock[]) => Promise<void>;
  aiParser?: (rawText: string) => Promise<ParsedSubjectBlock[]>;
}

export function SyllabusImportDialog({
  open,
  onOpenChange,
  onImport,
  aiParser = parseSyllabusWithAi,
}: SyllabusImportDialogProps) {
  const [rawText, setRawText] = useState('');
  const [blocks, setBlocks] = useState<ParsedSubjectBlock[]>([]);
  const [manuallyEdited, setManuallyEdited] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [aiSource, setAiSource] = useState<'local' | 'ai'>('local');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTextChange = (next: string) => {
    setRawText(next);
    setErrorMsg(null);
    if (!manuallyEdited) {
      setBlocks(next.trim() ? parseSyllabusText(next) : []);
      setAiSource('local');
    }
  };

  const handleReparseLocal = () => {
    setErrorMsg(null);
    setManuallyEdited(false);
    setAiSource('local');
    setBlocks(rawText.trim() ? parseSyllabusText(rawText) : []);
  };

  const handleOrganizeWithAi = async () => {
    if (!rawText.trim()) return;
    setAiLoading(true);
    setErrorMsg(null);
    try {
      const result = await aiParser(rawText);
      setBlocks(result);
      setManuallyEdited(true);
      setAiSource('ai');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao organizar texto com IA.',
      );
    } finally {
      setAiLoading(false);
    }
  };

  const updateBlocks = (
    updater: (prev: ParsedSubjectBlock[]) => ParsedSubjectBlock[],
  ) => {
    setManuallyEdited(true);
    setBlocks((prev) => updater(structuredClone(prev)));
  };

  const handleAddSubject = () => {
    updateBlocks((prev) => [
      ...prev,
      { name: 'Nova Disciplina', topics: [{ title: 'Novo assunto', subtopics: [] }] },
    ]);
  };

  const handleRenameSubject = (sIdx: number, name: string) => {
    updateBlocks((prev) => {
      prev[sIdx].name = name;
      return prev;
    });
  };

  const handleDeleteSubject = (sIdx: number) => {
    updateBlocks((prev) => prev.filter((_, i) => i !== sIdx));
  };

  const handleAddTopic = (sIdx: number) => {
    updateBlocks((prev) => {
      prev[sIdx].topics.push({ title: 'Novo assunto', subtopics: [] });
      return prev;
    });
  };

  const handleRenameTopic = (sIdx: number, tIdx: number, title: string) => {
    updateBlocks((prev) => {
      prev[sIdx].topics[tIdx].title = title;
      return prev;
    });
  };

  const handleDeleteTopic = (sIdx: number, tIdx: number) => {
    updateBlocks((prev) => {
      prev[sIdx].topics = prev[sIdx].topics.filter((_, i) => i !== tIdx);
      return prev;
    });
  };

  const handlePromoteTopicToSubject = (sIdx: number, tIdx: number) => {
    updateBlocks((prev) => {
      const subj = prev[sIdx];
      const target = subj.topics[tIdx];
      if (!target) return prev;
      const newTopics = target.subtopics.map((st) => ({
        title: st,
        subtopics: [] as string[],
      }));
      subj.topics.splice(tIdx, 1);
      prev.splice(sIdx + 1, 0, {
        name: target.title,
        topics: newTopics.length > 0 ? newTopics : [{ title: target.title, subtopics: [] }],
      });
      return prev;
    });
  };

  const handleDemoteTopicToSubtopic = (sIdx: number, tIdx: number) => {
    if (tIdx <= 0) return;
    updateBlocks((prev) => {
      const subj = prev[sIdx];
      const current = subj.topics[tIdx];
      const parent = subj.topics[tIdx - 1];
      parent.subtopics.push(current.title, ...current.subtopics);
      subj.topics.splice(tIdx, 1);
      return prev;
    });
  };

  const handleMergeTopicWithPrev = (sIdx: number, tIdx: number) => {
    if (tIdx <= 0) return;
    updateBlocks((prev) => {
      const subj = prev[sIdx];
      const current = subj.topics[tIdx];
      const prevTopic = subj.topics[tIdx - 1];
      prevTopic.title = `${prevTopic.title} ${current.title}`.trim();
      prevTopic.subtopics.push(...current.subtopics);
      subj.topics.splice(tIdx, 1);
      return prev;
    });
  };

  const handleAddSubtopic = (sIdx: number, tIdx: number) => {
    updateBlocks((prev) => {
      prev[sIdx].topics[tIdx].subtopics.push('Novo subtópico');
      return prev;
    });
  };

  const handleRenameSubtopic = (
    sIdx: number,
    tIdx: number,
    subIdx: number,
    value: string,
  ) => {
    updateBlocks((prev) => {
      prev[sIdx].topics[tIdx].subtopics[subIdx] = value;
      return prev;
    });
  };

  const handlePromoteSubtopicToTopic = (
    sIdx: number,
    tIdx: number,
    subIdx: number,
  ) => {
    updateBlocks((prev) => {
      const subj = prev[sIdx];
      const title = subj.topics[tIdx].subtopics[subIdx];
      subj.topics[tIdx].subtopics.splice(subIdx, 1);
      subj.topics.splice(tIdx + 1, 0, { title, subtopics: [] });
      return prev;
    });
  };

  const handleMergeSubtopicWithPrev = (
    sIdx: number,
    tIdx: number,
    subIdx: number,
  ) => {
    if (subIdx <= 0) return;
    updateBlocks((prev) => {
      const subs = prev[sIdx].topics[tIdx].subtopics;
      subs[subIdx - 1] = `${subs[subIdx - 1]} ${subs[subIdx]}`.trim();
      subs.splice(subIdx, 1);
      return prev;
    });
  };

  const handleDeleteSubtopic = (
    sIdx: number,
    tIdx: number,
    subIdx: number,
  ) => {
    updateBlocks((prev) => {
      prev[sIdx].topics[tIdx].subtopics.splice(subIdx, 1);
      return prev;
    });
  };

  const cleanBlocks = blocks
    .map((b) => ({
      name: b.name.trim(),
      topics: b.topics
        .map((t) => ({
          title: t.title.trim(),
          subtopics: t.subtopics.map((s) => s.trim()).filter(Boolean),
        }))
        .filter((t) => t.title.length > 0),
    }))
    .filter((b) => b.name.length > 0 && b.topics.length > 0);

  const totalTopicsCount = cleanBlocks.reduce(
    (acc, b) =>
      acc + b.topics.reduce((tAcc, t) => tAcc + 1 + t.subtopics.length, 0),
    0,
  );

  const handleConfirmImport = async () => {
    if (cleanBlocks.length === 0) return;
    setImporting(true);
    setErrorMsg(null);
    try {
      await onImport(cleanBlocks);
      setRawText('');
      setBlocks([]);
      setManuallyEdited(false);
      onOpenChange(false);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao importar para o edital.',
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>Importar conteúdo programático</DialogTitle>
          <DialogDescription>
            Cole o edital em qualquer formato (PDF, texto corrido do Cebraspe/FGV,
            listas ou tópicos). Revise ou ajuste a estrutura abaixo antes de
            salvar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Textarea
            rows={6}
            placeholder={`Cole aqui o texto do edital...\n\nExemplo Cebraspe:\nDIREITO PENAL: 1 Aplicação da lei penal. 1.1 Princípios. 2 Teoria do crime.\n\nOu em lista:\nInformática:\n- Segurança da informação\n  * Criptografia`}
            value={rawText}
            onChange={(e) => handleTextChange(e.target.value)}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={!rawText.trim() || aiLoading}
                onClick={handleReparseLocal}
              >
                <RotateCcw className="h-3 w-3" />
                Reanalisar texto
              </Button>
              <Button
                type="button"
                size="xs"
                variant="secondary"
                disabled={!rawText.trim() || aiLoading}
                onClick={() => void handleOrganizeWithAi()}
              >
                <Sparkles className="h-3 w-3" />
                {aiLoading ? 'Organizando com IA...' : 'Organizar com IA'}
              </Button>
            </div>

            {cleanBlocks.length > 0 ? (
              <div className="flex items-center gap-1.5 text-xs">
                <Badge variant="outline">
                  {aiSource === 'ai' ? 'Estruturado com IA' : 'Leitura automática'}
                </Badge>
                <span className="text-muted-foreground">
                  {cleanBlocks.length} disciplina(s) • {totalTopicsCount} item(ns)
                </span>
              </div>
            ) : null}
          </div>

          {errorMsg ? (
            <p className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300">
              {errorMsg}
            </p>
          ) : null}

          {/* Pre-visualizacao editavel */}
          <div className="rounded-md border border-border bg-muted/30 p-3 max-h-72 overflow-y-auto space-y-3">
            {blocks.length === 0 ? (
              <p className="text-xs text-muted-foreground text-center py-4">
                Cole o conteúdo acima para gerar a pré-visualização editável.
              </p>
            ) : (
              blocks.map((block, sIdx) => (
                <div
                  key={sIdx}
                  className="rounded-md border border-border bg-card p-2.5 space-y-2"
                >
                  <div className="flex items-center gap-1.5">
                    <Badge variant="default" className="shrink-0 text-[10px]">
                      Disciplina
                    </Badge>
                    <Input
                      aria-label={`Disciplina ${sIdx + 1}`}
                      value={block.name}
                      onChange={(e) => handleRenameSubject(sIdx, e.target.value)}
                      className="h-7 text-xs font-semibold"
                    />
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => handleAddTopic(sIdx)}
                    >
                      <Plus className="h-3 w-3" />
                      Assunto
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      aria-label="Remover disciplina da pré-visualização"
                      onClick={() => handleDeleteSubject(sIdx)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  <div className="space-y-1.5 pl-2">
                    {block.topics.map((topic, tIdx) => (
                      <div key={tIdx} className="space-y-1">
                        <div className="flex items-center gap-1">
                          <Input
                            aria-label={`Assunto ${tIdx + 1}`}
                            value={topic.title}
                            onChange={(e) =>
                              handleRenameTopic(sIdx, tIdx, e.target.value)
                            }
                            className="h-7 text-xs"
                          />
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 shrink-0"
                            title="Promover para disciplina"
                            aria-label="Promover assunto para disciplina"
                            onClick={() =>
                              handlePromoteTopicToSubject(sIdx, tIdx)
                            }
                          >
                            <ArrowUp className="h-3 w-3" />
                          </Button>
                          {tIdx > 0 ? (
                            <>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 shrink-0"
                                title="Tornar subtópico do anterior"
                                aria-label="Tornar subtópico do anterior"
                                onClick={() =>
                                  handleDemoteTopicToSubtopic(sIdx, tIdx)
                                }
                              >
                                <CornerDownRight className="h-3 w-3" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="h-7 w-7 shrink-0"
                                title="Unir com o assunto anterior"
                                aria-label="Unir com o assunto anterior"
                                onClick={() =>
                                  handleMergeTopicWithPrev(sIdx, tIdx)
                                }
                              >
                                <Merge className="h-3 w-3" />
                              </Button>
                            </>
                          ) : null}
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 shrink-0"
                            title="Adicionar subtópico"
                            aria-label="Adicionar subtópico"
                            onClick={() => handleAddSubtopic(sIdx, tIdx)}
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                            aria-label="Remover assunto"
                            onClick={() => handleDeleteTopic(sIdx, tIdx)}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>

                        {topic.subtopics.length > 0 ? (
                          <div className="pl-5 space-y-1">
                            {topic.subtopics.map((sub, subIdx) => (
                              <div
                                key={subIdx}
                                className="flex items-center gap-1"
                              >
                                <span className="text-xs text-muted-foreground">
                                  ↳
                                </span>
                                <Input
                                  aria-label={`Subtópico ${subIdx + 1}`}
                                  value={sub}
                                  onChange={(e) =>
                                    handleRenameSubtopic(
                                      sIdx,
                                      tIdx,
                                      subIdx,
                                      e.target.value,
                                    )
                                  }
                                  className="h-7 text-xs"
                                />
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 shrink-0"
                                  title="Promover para assunto"
                                  aria-label="Promover para assunto"
                                  onClick={() =>
                                    handlePromoteSubtopicToTopic(
                                      sIdx,
                                      tIdx,
                                      subIdx,
                                    )
                                  }
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </Button>
                                {subIdx > 0 ? (
                                  <Button
                                    type="button"
                                    size="icon"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0"
                                    title="Unir com subtópico anterior"
                                    aria-label="Unir com subtópico anterior"
                                    onClick={() =>
                                      handleMergeSubtopicWithPrev(
                                        sIdx,
                                        tIdx,
                                        subIdx,
                                      )
                                    }
                                  >
                                    <Merge className="h-3 w-3" />
                                  </Button>
                                ) : null}
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-7 w-7 shrink-0 text-muted-foreground hover:text-destructive"
                                  aria-label="Remover subtópico"
                                  onClick={() =>
                                    handleDeleteSubtopic(sIdx, tIdx, subIdx)
                                  }
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}

            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={handleAddSubject}
            >
              <Plus className="h-3 w-3" />
              Adicionar disciplina na pré-visualização
            </Button>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={importing || cleanBlocks.length === 0}
            onClick={() => void handleConfirmImport()}
          >
            {importing ? 'Importando...' : 'Importar para o edital'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
