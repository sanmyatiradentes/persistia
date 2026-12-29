// Reteste de 28/12/2026: plano em dobro, título, questão idêntica e números que não batiam entre as telas.
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { banco, chamar, teste, fim, novoAluno, cliente } = require('./_apoio');
const S = require('../../api/_semelhanca'), R = require('../../api/_repetidos'), P = require('../../api/_plano');
const conj = l => new Set(l.map(n => S.norma(S.semNumero(n))));
const ed = (titulo, cargo, data_prova, topicos) => ({ titulo, cargo, data_prova, topicos: conj(topicos) });
const JUNTO = ['Compreensão e interpretação de textos; ortografia oficial; acentuação gráfica', 'Concordância verbal e nominal, regência e crase',
  'Princípios da administração pública; atos administrativos', 'Licitações e contratos: Lei 14.133/2021', 'Controle de constitucionalidade; direitos fundamentais'];
const REPARTIDO = ['1 Compreensão de textos', '2 Interpretação de textos', '3 Ortografia oficial', '4 Acentuação gráfica', '5 Concordância verbal', '6 Concordância nominal',
  '7 Regência', '8 Crase', '9 Princípios da administração pública', '10 Atos administrativos', '11 Licitações', '12 Contratos: Lei 14.133/2021', '13 Direitos fundamentais', '14 Controle de constitucionalidade'];
const SAUDE = ['Anatomia do sistema nervoso', 'Farmacologia clínica dos anestésicos', 'Vigilância epidemiológica e sanitária', 'Enfermagem cirúrgica', 'Ética profissional do enfermeiro', 'Imunização e calendário vacinal'];
const ce = (enunciado, gabarito) => ({ enunciado, gabarito, comentario: 'c' });
const me = (enunciado, alternativas, correta) => ({ enunciado, alternativas, correta, comentario: 'c' });
const grupos = l => new Set(S.gruposDeQuestoes(l)).size;

(async () => {
  await teste('o mesmo edital lido de dois jeitos (assuntos juntos ou repartidos) é um concurso só', () => {
    assert.ok(R.mesmoEdital(ed('SEDUC AM', 'Professor', '2027-03-07', JUNTO), ed('SEDUC AM', 'Professor', '2027-03-07', REPARTIDO)));
    assert.ok(R.mesmoEdital(ed('SEDUC AM — Professor — Professor', 'Professor', null, JUNTO), ed('SEDUC AM — Professor', 'Professor', '2027-03-07', REPARTIDO)));
    assert.ok(R.mesmoEdital(ed('Concurso Público SEDUC/AM 2026', 'Professor', '2027-03-07', JUNTO), ed('SEDUC AM', 'Professor', '2027-03-07', REPARTIDO)));
  });
  await teste('concursos que continuam separados', () => {
    const a = ed('SEDUC AM', 'Professor', '2027-03-07', JUNTO);
    for (const b of [
      ed('SEDUC AM', 'Pedagogo', '2027-03-07', JUNTO), ed('SEDUC AM', 'Professor', '2027-03-07', SAUDE),
      ed('SEDUC PA', 'Professor', '2027-03-07', REPARTIDO), ed('SEMED Manaus', 'Professor', '2027-03-07', REPARTIDO),
      ed('TJ AM', 'Professor', '2027-03-07', REPARTIDO), ed('SEDUC', 'Professor', '2027-03-07', REPARTIDO),
      ed('Concurso SEDUC AM', 'Professor', '2029-03-07', REPARTIDO), ed('SEDUC AM', '', '2027-03-07', SAUDE)
    ]) assert.ok(!R.mesmoEdital(a, b), b.titulo + ' ' + b.cargo);
    assert.ok(!R.mesmoEdital(ed('SEDUC AM 2024', 'Professor', null, JUNTO), ed('Concurso SEDUC AM 2026', 'Professor', null, REPARTIDO)));
    assert.ok(!R.mesmoEdital(ed('Polícia Civil AM', 'Perito', null, JUNTO), ed('Polícia Civil', 'Perito', null, SAUDE)));
  });
  await teste('assunto repetido no edital: junta a mesma matéria com outro nome; separa o que é outra aula', () => {
    const fora = l => R.assuntosAMais(l.map(([disciplina, nome], i) => ({ id: String(i), nome, disciplina, edital_id: 'e', feitas: 0 }))).size;
    assert.equal(fora([['Noções de Direito Administrativo', '1.2 Atos administrativos'], ['Direito Administrativo', 'Atos administrativos']]), 1);
    assert.equal(fora([['Direito Administrativo', 'Lei nº 8.112/1990'], ['Legislação', '3. Lei nº 8.112/1990']]), 1);
    const separados = [['Direito Civil', 'Responsabilidade civil'], ['Direito Administrativo', 'Responsabilidade civil'], ['Direito Penal', 'Princípios'], ['Direito Tributário', 'Princípios'],
      ['Informática', 'Segurança'], ['Direito do Trabalho', 'Segurança'], ['Legislação', 'Lei nº 8.112/1990'], ['Legislação', 'Lei nº 8.429/1992'], ['Legislação', 'Lei nº 8.112/1990, arts. 116 a 142'],
      ['Matemática', 'Funções'], ['Direito Administrativo', 'Funções'], ['Língua Inglesa', 'Interpretação de textos'], ['Língua Portuguesa', 'Interpretação de textos'],
      ['Direito Processual Penal', 'Recursos'], ['Direito Processual Civil', 'Recursos'], ['Português', 'Concordância verbal'], ['Português', 'Concordância nominal']];
    assert.equal(fora(separados), 0);
  });
  await teste('título: sem cargo em dobro e sem palavra pela metade; o resto não muda', () => {
    assert.equal(S.tituloDoEdital('SEDUC — Professor — Professor'), 'SEDUC — Professor');
    assert.equal(S.tituloDoEdital('SEDUC Professor de História — Professor de História'), 'SEDUC Professor de História');
    for (const t of ['SEDUC — Professor', 'TJ-SP 2026', 'Banco do Brasil - Escriturário', 'TRT 11ª Região — Analista — Área Judiciária', 'Meu edital', 'PC/AM: Perito', 'Pré-edital INSS', 'Concurso 01/2026'])
      assert.equal(S.tituloDoEdital(t), t);
    const longo = S.cortar('palavra comprida '.repeat(30), 220);
    assert.ok(longo.length <= 220 && /(palavra|comprida)…$/.test(longo));
  });
  await teste('questão idêntica: número, banca, letra e ordem das alternativas não fazem outra', () => {
    const alt = ['Legalidade', 'Moralidade', 'Eficiência', 'Publicidade'];
    assert.equal(grupos([me('Qual princípio exige ato público?', alt, 3), me('Questão 4: Qual princípio exige ato público?', ['A) Publicidade', 'B) Eficiência', 'C) Moralidade', 'D) Legalidade'], 0)]), 1);
    assert.equal(grupos([me('(FGV - 2023) Qual princípio exige ato público?', alt, 3), me('Qual princípio exige ato público?', alt, 1)]), 1);
    assert.equal(grupos([ce('2) A posse ocorre em trinta dias.', true), ce('A posse ocorre em trinta dias.', true)]), 1);
  });
  await teste('questões parecidas que são outras continuam as duas', () => {
    const alt = ['Legalidade', 'Moralidade', 'Eficiência', 'Publicidade'];
    const pares = [
      [ce('A posse ocorre em trinta dias.', true), ce('A posse ocorre em quinze dias.', false)],
      [ce('É vedada a acumulação de cargos.', true), ce('É permitida a acumulação de cargos.', false)],
      [ce('Refiro-me à aluna.', true), ce('Refiro-me a aluna.', false)],
      [ce('Compete à União legislar sobre direito penal.', true), ce('Compete ao estado legislar sobre direito penal.', false)],
      [ce('O ato vinculado admite revogação.', false), ce('O ato discricionário admite revogação.', true)],
      [ce('O crime doloso admite tentativa.', true), ce('O crime culposo admite tentativa.', false)],
      [ce('Os alunos, chegaram cedo.', false), ce('Os alunos chegaram cedo.', true)],
      [ce('(Lei 8.112/1990) A posse é pessoal.', true), ce('(Lei 8.429/1992) A posse é pessoal.', true)],
      [me('Qual princípio exige ato público?', alt, 3), me('Qual princípio exige rendimento funcional?', alt, 2)],
      [me('Assinale a alternativa correta sobre a posse.', alt, 0), me('Assinale a alternativa incorreta sobre a posse.', alt, 0)],
      [me('Assinale a correta.', ['uma', 'duas', 'três', 'quatro'], 0), me('Assinale a correta.', ['cinco', 'seis', 'sete', 'oito'], 0)],
      [me('Quanto é 2 + 2?', ['3', '4', '5', '6'], 1), me('Quanto é 2 + 3?', ['3', '4', '5', '6'], 2)],
      [me('O prazo de 5 dias refere-se a quê?', alt, 0), me('O prazo de 10 dias refere-se a quê?', alt, 0)],
      [me('Qual é o valor?', ['A - B', 'C - B', 'D', 'E'], 0), me('Qual é o valor?', ['A - B', 'C - D', 'D', 'E'], 1)],
      [me('Escolha a grafia certa.', ['à noite', 'as vezes', 'a pé', 'à toa'], 0), me('Escolha a grafia certa.', ['a noite', 'às vezes', 'à pé', 'a toa'], 1)]
    ];
    pares.forEach((p, i) => assert.equal(grupos(p), 2, 'par ' + (i + 1)));
  });
  await teste('a parte 2 não repete questão da parte 1; sem outra questão, fica como está', () => {
    const p1 = { questoes: [ce('A posse ocorre em trinta dias.', true)], questoes_me: [] };
    const p2 = { questoes: [ce('A posse ocorre em trinta dias.', true), ce('A remoção pode ser de ofício.', true)], questoes_me: [] };
    assert.deepEqual(S.semAsDeOutraParte(p2, [p1]).questoes.map(q => q.enunciado), ['A remoção pode ser de ofício.']);
    assert.equal(p2.questoes.length, 2);
    assert.equal(S.semAsDeOutraParte(p1, [p1]).questoes.length, 1);
  });

  const token = await novoAluno(), salvar = (titulo, tops, mais) => chamar('edital', { token, corpo: Object.assign({ etapa: 'salvar', titulo, cargo: 'Professor', data_prova: '2027-03-07',
    disciplinas: [{ nome: 'Programa', topicos: tops.map(nome => ({ nome, horas: 3 })) }] }, mais) });
  const aluno = () => banco.prepare('SELECT id FROM alunos LIMIT 1').get().id;
  await teste('cadastrar de novo o mesmo edital, com outra divisão dos assuntos, devolve o que já existe', async () => {
    const a = (await salvar('SEDUC AM', JUNTO)).d, b = (await salvar('SEDUC AM', REPARTIDO)).d;
    assert.equal(b.edital_id, a.edital_id);
    assert.equal(b.n_topicos, JUNTO.length);
  });
  await teste('cópia já gravada: Plano, Evolução, Meus editais e Painel dão os mesmos números', async () => {
    await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
    const primeiro = banco.prepare('SELECT id FROM editais').get().id;
    await salvar('SEDUC AM', REPARTIDO, { outro_mesmo_assim: true });
    assert.equal(banco.prepare('SELECT COUNT(*) AS n FROM editais').get().n, 2);
    await chamar('cronograma', { token, corpo: { gerar: true, horas_dia: 2, dias_semana: 7 } });
    await chamar('editais', { token, corpo: { ativar: primeiro } });
    const c = (await chamar('cronograma', { token })).d.resumo, v = (await chamar('dashboard', { token })).d.cobertura;
    const l = (await chamar('editais', { token })).d, e = l.editais.find(x => x.id === primeiro), t = (await P.totaisDosAlunos(cliente))[aluno()];
    assert.equal(c.assuntos, JUNTO.length);
    assert.ok(c.total > c.assuntos, 'assunto de 3 h em dias de 2 h tem mais de uma sessão');
    assert.deepEqual([v.assuntos, v.total], [c.assuntos, c.total]);
    assert.deepEqual([e.n_topicos, e.sessoes], [c.assuntos, c.total]);
    assert.deepEqual([t.assuntos, t.sessoes, t.dias, t.horas], [c.assuntos, c.total, c.dias, c.horas_totais]);
    assert.equal(l.editais.find(x => x.id !== primeiro).copia_de, primeiro);
    assert.deepEqual([l.soma.editais, l.soma.horas_plano], [1, c.horas_totais]);
  });
  await teste('nada é apagado: os dois cadastros e as sessões continuam no banco', () => {
    assert.equal(banco.prepare('SELECT COUNT(*) AS n FROM editais').get().n, 2);
    assert.equal(banco.prepare('SELECT COUNT(DISTINCT edital_id) AS n FROM cronograma').get().n, 2);
  });
  await teste('tela: cada número diz o que conta e título comprido não é cortado', () => {
    const h = fs.readFileSync(path.join(__dirname, '../../index.html'), 'utf8');
    assert.ok(!/assunto\(s\) por dia|n_topicos \+ ' tópicos'/.test(h));
    assert.ok(h.includes('contaDoPlano(d.resumo.assuntos'));
    for (const c of ['.l-top .ttl b{', '.esp-top .ttl b{', '.vjan-tt small{', '.ad-aba small{', '.ed-doc .ed-nome{']) {
      const i = h.indexOf(c); assert.ok(i > 0 && !h.slice(i, h.indexOf('}', i)).includes('nowrap'), c);
    }
    assert.ok(h.includes('body.vjan-aberta .wafab{display:none'));
  });
  fim();
})();
