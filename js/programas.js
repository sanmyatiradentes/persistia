// Programa básico para quem ainda não tem edital (23/12/2026).
// Matérias comuns em concursos de cada área, com horas de estudo e um peso inicial
// (0 a 10) para a ordem. Nada aqui passa pela IA: quando sair o edital de verdade,
// a pessoa envia e o plano é refeito com ele.
// Cada tópico: [nome, horas, peso]
(function () {
  var PORTUGUES = ['Língua Portuguesa', [
    ['Compreensão e interpretação de textos', 2, 10], ['Tipos e gêneros textuais', 1, 6], ['Ortografia oficial e acentuação gráfica', 1, 6],
    ['Emprego das classes de palavras', 2, 8], ['Concordância verbal e nominal', 2, 9], ['Regência verbal e nominal', 1.5, 8],
    ['Emprego do sinal indicativo de crase', 1, 9], ['Emprego dos sinais de pontuação', 1.5, 9], ['Coesão e coerência textual', 1.5, 8]]];
  var LOGICA = ['Raciocínio Lógico', [
    ['Proposições, conectivos e tabela-verdade', 2, 9], ['Equivalências e negação de proposições', 1.5, 9], ['Lógica de argumentação', 1.5, 8],
    ['Conjuntos e diagramas lógicos', 1.5, 7], ['Porcentagem, razão e proporção', 2, 8], ['Análise combinatória e probabilidade', 2, 7]]];
  var INFORMATICA = ['Noções de Informática', [
    ['Sistema operacional Windows', 1, 7], ['Editor de textos e planilhas eletrônicas', 2, 8], ['Internet, navegadores e correio eletrônico', 1, 7],
    ['Segurança da informação', 1.5, 9], ['Armazenamento em nuvem e cópias de segurança', 1, 6]]];
  var CONSTITUCIONAL = ['Direito Constitucional', [
    ['Princípios fundamentais da Constituição', 1, 7], ['Direitos e deveres individuais e coletivos', 2, 10], ['Direitos sociais e nacionalidade', 1.5, 7],
    ['Direitos políticos e partidos políticos', 1, 6], ['Administração Pública na Constituição', 2, 9], ['Organização dos Poderes', 2, 7]]];
  var ADMINISTRATIVO = ['Direito Administrativo', [
    ['Princípios da Administração Pública', 1, 9], ['Organização administrativa', 1.5, 7], ['Atos administrativos', 2, 9],
    ['Poderes administrativos', 1.5, 8], ['Licitações e contratos: Lei nº 14.133/2021', 2, 8], ['Improbidade administrativa: Lei nº 8.429/1992', 1.5, 8],
    ['Responsabilidade civil do Estado', 1, 7]]];
  var ETICA = ['Ética no Serviço Público', [['Ética e função pública', 1, 6], ['Lei de Acesso à Informação: Lei nº 12.527/2011', 1, 6]]];

  window.PERSIS_PROGRAMAS = {
    policial: { nome: 'Carreiras policiais', icone: '🚓', materias: [PORTUGUES, LOGICA, INFORMATICA, CONSTITUCIONAL, ADMINISTRATIVO,
      ['Direito Penal', [['Aplicação da lei penal', 1.5, 8], ['Teoria do crime', 2, 9], ['Crimes contra a pessoa', 2, 9], ['Crimes contra o patrimônio', 2, 9], ['Crimes contra a Administração Pública', 2, 8]]],
      ['Direito Processual Penal', [['Inquérito policial', 2, 10], ['Ação penal', 1.5, 8], ['Prisão em flagrante, preventiva e temporária', 2, 10], ['Provas no processo penal', 2, 9]]],
      ['Legislação Penal Especial', [['Lei de Drogas: Lei nº 11.343/2006', 1.5, 9], ['Estatuto do Desarmamento: Lei nº 10.826/2003', 1.5, 8], ['Lei Maria da Penha: Lei nº 11.340/2006', 1, 8], ['Abuso de autoridade: Lei nº 13.869/2019', 1, 8]]]] },
    pericia: { nome: 'Perícia oficial', icone: '🔬', materias: [PORTUGUES, LOGICA, INFORMATICA, CONSTITUCIONAL, ADMINISTRATIVO,
      ['Criminalística', [['Conceito, princípios e finalidade da criminalística', 1, 8], ['Local de crime: isolamento, preservação e levantamento', 2, 10], ['Vestígios, evidências e indícios', 1.5, 9], ['Documentos periciais: laudo e parecer', 1.5, 8]]],
      ['Medicina Legal', [['Traumatologia forense', 2, 9], ['Tanatologia forense', 2, 9], ['Asfixiologia forense', 1.5, 7]]],
      ['Processo Penal aplicado à perícia', [['Exame de corpo de delito e perícias em geral no Código de Processo Penal', 2, 10], ['Cadeia de custódia no Código de Processo Penal', 1.5, 10]]]] },
    tribunais: { nome: 'Tribunais', icone: '⚖️', materias: [PORTUGUES, LOGICA, INFORMATICA, CONSTITUCIONAL, ADMINISTRATIVO,
      ['Direito Processual Civil', [['Atos processuais e prazos', 2, 9], ['Partes, procuradores e juiz', 1.5, 8], ['Petição inicial, contestação e audiências', 2, 8], ['Sentença e recursos', 2, 8]]],
      ['Direito Civil', [['Lei de Introdução às Normas do Direito Brasileiro', 1, 8], ['Pessoas naturais e jurídicas', 1.5, 8], ['Negócio jurídico, prescrição e decadência', 2, 7]]],
      ['Direitos das pessoas com deficiência', [['Estatuto da Pessoa com Deficiência: Lei nº 13.146/2015', 1.5, 8]]]] },
    administrativa: { nome: 'Área administrativa', icone: '🗂️', materias: [PORTUGUES, LOGICA, INFORMATICA, CONSTITUCIONAL, ADMINISTRATIVO, ETICA,
      ['Administração Geral e Pública', [['Funções administrativas: planejar, organizar, dirigir e controlar', 2, 9], ['Gestão de pessoas', 1.5, 8], ['Gestão de processos e qualidade', 1.5, 7], ['Modelos de Administração Pública', 1, 7]]],
      ['Arquivologia', [['Conceitos e princípios de arquivologia', 1, 8], ['Gestão de documentos e protocolo', 1.5, 8], ['Classificação e temporalidade de documentos', 1, 7]]],
      ['Redação Oficial', [['Manual de Redação da Presidência da República', 1.5, 8]]]] },
    saude: { nome: 'Saúde', icone: '🩺', materias: [PORTUGUES, LOGICA, INFORMATICA, ETICA,
      ['Saúde Pública e SUS', [['Saúde na Constituição Federal: artigos 196 a 200', 1, 10], ['Princípios e diretrizes do SUS: Lei nº 8.080/1990', 2, 10], ['Participação da comunidade no SUS: Lei nº 8.142/1990', 1, 9], ['Decreto nº 7.508/2011', 1, 8], ['Atenção primária à saúde e Estratégia Saúde da Família', 1.5, 9], ['Vigilância em saúde e notificação compulsória', 1.5, 8], ['Política Nacional de Humanização', 1, 7], ['Segurança do paciente e biossegurança', 1.5, 7]]]] },
    educacao: { nome: 'Educação', icone: '📚', materias: [PORTUGUES, LOGICA, INFORMATICA, ETICA,
      ['Legislação Educacional', [['Educação na Constituição Federal: artigos 205 a 214', 1, 9], ['Lei de Diretrizes e Bases da Educação: Lei nº 9.394/1996', 2, 10], ['Estatuto da Criança e do Adolescente: Lei nº 8.069/1990', 2, 9], ['Base Nacional Comum Curricular', 2, 9], ['Educação especial na perspectiva inclusiva', 1.5, 8]]],
      ['Conhecimentos Pedagógicos', [['Teorias da aprendizagem: Piaget, Vygotsky e Wallon', 2, 9], ['Tendências pedagógicas', 1.5, 8], ['Planejamento e didática', 1.5, 8], ['Avaliação da aprendizagem', 1.5, 9], ['Projeto político-pedagógico e gestão democrática', 1, 8]]]] }
  };
})();
