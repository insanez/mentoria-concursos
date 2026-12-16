import type { ParsedSubjectBlock } from './domain';

export interface PresetExamDefinition {
  key: string;
  name: string;
  organization: string;
  examDate: string | null;
  subjects: ParsedSubjectBlock[];
}

export const PRESET_EDITAIS: PresetExamDefinition[] = [
  {
    key: 'pcpe-2026',
    name: 'PCPE — Agente e Escrivão',
    organization: 'Cebraspe',
    examDate: '2027-03-01',
    subjects: [
      {
        name: 'Língua Portuguesa',
        topics: [
          {
            title: 'Compreensão e interpretação de textos',
            subtopics: [
              'Compreensão de textos de gêneros variados',
              'Reconhecimento de tipos e gêneros textuais',
              'Coesão e coerência textual',
            ],
          },
          {
            title: 'Ortografia e morfologia',
            subtopics: [
              'Ortografia oficial e acentuação gráfica',
              'Emprego das classes de palavras',
              'Semântica e significação das palavras',
            ],
          },
          {
            title: 'Sintaxe, pontuação e reescrita',
            subtopics: [
              'Sintaxe da oração e do período (coordenação e subordinação)',
              'Concordância verbal e nominal',
              'Regência verbal e nominal e emprego da crase',
              'Pontuação e reescrita de frases e parágrafos',
            ],
          },
        ],
      },
      {
        name: 'Noções de Direito Constitucional',
        topics: [
          {
            title: 'Princípios, direitos e garantias fundamentais',
            subtopics: [
              'Princípios fundamentais da CF/1988',
              'Direitos e deveres individuais e coletivos',
              'Direitos sociais, nacionalidade e direitos políticos',
              'Partidos políticos',
            ],
          },
          {
            title: 'Organização do Estado e Administração Pública',
            subtopics: [
              'Organização político-administrativa da República',
              'Administração Pública: disposições gerais e servidores públicos',
            ],
          },
          {
            title: 'Organização dos Poderes e Segurança Pública',
            subtopics: [
              'Poder Executivo, Poder Legislativo e Poder Judiciário',
              'Funções essenciais à Justiça',
              'Defesa do Estado e Segurança Pública (Art. 144 da CF/88)',
            ],
          },
        ],
      },
      {
        name: 'Noções de Direito Administrativo',
        topics: [
          {
            title: 'Estado, governo, administração e princípios',
            subtopics: [
              'Conceitos, elementos e poderes de Estado',
              'Princípios básicos da Administração Pública',
            ],
          },
          {
            title: 'Poderes e atos administrativos',
            subtopics: [
              'Poderes vinculado, discricionário, hierárquico, disciplinar, regulamentar e de polícia',
              'Atos administrativos: conceito, requisitos, atributos e classificação',
              'Espécies e desfazimento dos atos (anulação, revogação e cassação)',
            ],
          },
          {
            title: 'Serviços públicos, controle e responsabilidade',
            subtopics: [
              'Serviços públicos: conceito, princípios e regulação',
              'Controle da Administração Pública',
              'Responsabilidade civil do Estado',
              'Lei de Improbidade Administrativa (Lei nº 8.429/1992)',
            ],
          },
        ],
      },
      {
        name: 'Noções de Direito Penal',
        topics: [
          {
            title: 'Aplicação da lei penal',
            subtopics: [
              'Princípios constitucionais e legais aplicáveis',
              'Lei penal no tempo e no espaço (territorialidade e extraterritorialidade)',
            ],
          },
          {
            title: 'Teoria do crime e concurso de pessoas',
            subtopics: [
              'Conceito de crime e infração penal',
              'Fato típico e tipicidade',
              'Ilicitude (antijuridicidade) e excludentes',
              'Culpabilidade e imputabilidade penal',
              'Concurso de pessoas',
            ],
          },
          {
            title: 'Crimes em espécie',
            subtopics: [
              'Crimes contra a pessoa',
              'Crimes contra o patrimônio',
              'Crimes contra a administração pública (por funcionário público e por particular)',
            ],
          },
        ],
      },
      {
        name: 'Noções de Direito Processual Penal',
        topics: [
          {
            title: 'Inquérito policial e ação penal',
            subtopics: [
              'Inquérito policial: histórico, natureza, características, instauração e prazos',
              'Ação penal: espécies, condições e princípios',
            ],
          },
          {
            title: 'Jurisdição, competência e provas',
            subtopics: [
              'Jurisdição e competência no processo penal',
              'Teoria geral da prova, exames periciais e cadeia de custódia',
              'Testemunhas, interrogatório, confissão, indícios e busca e apreensão',
            ],
          },
          {
            title: 'Prisões e medidas cautelares',
            subtopics: [
              'Prisão em flagrante',
              'Prisão preventiva e prisão temporária',
              'Medidas cautelares diversas da prisão e liberdade provisória',
            ],
          },
        ],
      },
      {
        name: 'Legislação Estadual (PE)',
        topics: [
          {
            title: 'Constituição do Estado de Pernambuco',
            subtopics: [
              'Da Segurança Pública e da Polícia Civil (Artigos 101 a 105-B)',
            ],
          },
          {
            title: 'Estatutos e Lei Orgânica da Polícia Civil de Pernambuco',
            subtopics: [
              'Estatuto do Policial Civil de Pernambuco (Lei nº 6.425/1972)',
              'Estatuto dos Funcionários Públicos Civis de PE (Lei nº 6.123/1968)',
              'Leis Complementares Estaduais nº 137/2008 e nº 317/2015',
            ],
          },
        ],
      },
      {
        name: 'Informática',
        topics: [
          {
            title: 'Hardware, software e sistemas operacionais',
            subtopics: [
              'Conceitos básicos de hardware e software',
              'Sistemas operacionais Windows e Linux',
              'Suítes de escritório (Microsoft Office e LibreOffice)',
            ],
          },
          {
            title: 'Redes, internet e computação em nuvem',
            subtopics: [
              'Redes de computadores, internet e intranet',
              'Noções básicas de computação em nuvem (cloud computing)',
            ],
          },
          {
            title: 'Segurança da informação',
            subtopics: [
              'Conceitos de segurança e malwares (vírus, worms, trojans, ransomware)',
              'Criptografia, assinaturas digitais e certificados digitais',
              'Procedimentos de backup e cópias de segurança',
            ],
          },
        ],
      },
      {
        name: 'Raciocínio Lógico',
        topics: [
          {
            title: 'Lógica proposicional e argumentação',
            subtopics: [
              'Estruturas lógicas, proposições e conectivos',
              'Equivalências e implicações lógicas',
              'Lógica de argumentação e diagramas lógicos',
            ],
          },
          {
            title: 'Contagem, probabilidade e problemas',
            subtopics: [
              'Princípios de contagem e probabilidade',
              'Problemas aritméticos, geométricos e matriciais',
            ],
          },
        ],
      },
      {
        name: 'Estatística',
        topics: [
          {
            title: 'Estatística descritiva',
            subtopics: [
              'Medidas de posição: média, mediana e moda',
              'Medidas de dispersão: variância e desvio padrão',
            ],
          },
          {
            title: 'Probabilidade e inferência básica',
            subtopics: [
              'Noções de probabilidade',
              'Amostragem e distribuições estatísticas básicas',
            ],
          },
        ],
      },
      {
        name: 'Contabilidade Geral (Cargo: Agente)',
        topics: [
          {
            title: 'Fundamentos e patrimônio',
            subtopics: [
              'Conceitos básicos, objeto e campo de aplicação',
              'Patrimônio, contas e plano de contas',
              'Atos e fatos administrativos',
            ],
          },
          {
            title: 'Escrituração e demonstrações contábeis',
            subtopics: [
              'Método das partidas dobradas e lançamentos',
              'Balanço Patrimonial (BP)',
              'Demonstração do Resultado do Exercício (DRE)',
            ],
          },
        ],
      },
      {
        name: 'Noções de Arquivologia (Cargo: Escrivão)',
        topics: [
          {
            title: 'Conceitos fundamentais e ciclo de vida',
            subtopics: [
              'Arquivos correntes, intermediários e permanentes',
              'Gêneros, espécies, tipos e formas documentais',
              'Ciclo vital dos documentos (produção, utilização e destinação)',
            ],
          },
          {
            title: 'Gestão, avaliação e arquivamento',
            subtopics: [
              'Tabelas de temporalidade e avaliação documental',
              'Sistemas, métodos de arquivamento, arranjo e indexação',
              'Gestão e preservação de documentos físicos e digitais',
            ],
          },
        ],
      },
      {
        name: 'Atualidades (Prova Discursiva)',
        topics: [
          {
            title: 'Temas atuais de Segurança Pública',
            subtopics: [
              'Criminalidade, políticas públicas de segurança e inteligência policial',
              'Direitos humanos e cidadania aplicados à atuação policial',
            ],
          },
        ],
      },
    ],
  },
];
