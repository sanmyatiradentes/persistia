// Formato da prova objetiva, tirado do PRÓPRIO edital (Decifrando Bancas).
//
// Fama de banca não serve de regra: em 30/11/2026, nos 6 editais oficiais lidos
// (Cebraspe PC-PE e SEAP-PE, FGV CRO-PR, FCC DPE-AM e Banestes, Quadrix SEDES-DF)
// todos eram de múltipla escolha com 5 alternativas — inclusive Cebraspe e
// Quadrix, conhecidas pelo Certo/Errado. Por isso o formato vem do edital, com
// o item citado, e as questões do aluno seguem a prova DELE.

const SCHEMA_FORMATO = {
  type: 'object',
  properties: {
    tipo: { type: 'string', nullable: true },          // multipla_escolha | certo_errado | misto
    alternativas: { type: 'integer', nullable: true },  // 4 ou 5 (múltipla escolha)
    penalidade: { type: 'boolean', nullable: true },    // resposta errada desconta/anula certa
    discursiva: { type: 'boolean', nullable: true },
    item: { type: 'string', nullable: true },           // número do item do edital (ex.: "8.2")
    trecho: { type: 'string', nullable: true }          // cópia literal do item, até 350 caracteres
  },
  required: ['tipo']
};

const REGRA_FORMATO = `
FORMATO DA PROVA OBJETIVA (campo "formato"), copiado do item do edital que descreve as questões:
- tipo: "multipla_escolha", "certo_errado" (itens para julgar como CERTO ou ERRADO) ou "misto"; null se o edital não disser.
- alternativas: quantas opções por questão de múltipla escolha (ex.: 5 para A–E); null se não for múltipla escolha.
- penalidade: true SOMENTE se o edital disser que resposta errada desconta ou anula resposta certa; false se não disser.
- discursiva: true se houver prova discursiva ou redação.
- item: o número do item do edital (ex.: "8.2"); trecho: cópia LITERAL desse item, até 350 caracteres. Não parafraseie.`;

function normalizarFormato(f) {
  if (!f || typeof f !== 'object') return null;
  const tipo = ['multipla_escolha', 'certo_errado', 'misto'].includes(f.tipo) ? f.tipo : null;
  if (!tipo) return null;
  const alt = Number(f.alternativas);
  return {
    tipo,
    alternativas: tipo !== 'certo_errado' && [4, 5].includes(alt) ? alt : (tipo === 'certo_errado' ? null : 5),
    penalidade: f.penalidade === true,
    discursiva: f.discursiva === true,
    item: f.item ? String(f.item).slice(0, 20) : null,
    trecho: f.trecho ? String(f.trecho).replace(/\s+/g, ' ').slice(0, 350) : null
  };
}

// Instrução para a IA que escreve as questões do assunto.
function instrucaoDoFormato(f, banca) {
  if (!f) return null;
  const cita = f.item ? ` (item ${f.item} do edital)` : '';
  if (f.tipo === 'certo_errado') {
    return `A prova objetiva deste concurso é de itens CERTO/ERRADO${cita}${f.penalidade ? ', e cada item errado anula um certo' : ''}. ` +
      `Capriche nos itens de Certo/Errado: afirmações completas, com a troca sutil de uma palavra, prazo ou exceção que torna o item errado. ` +
      `Faça as de múltipla escolha também, como treino extra.`;
  }
  const n = f.alternativas || 5;
  return `A prova objetiva deste concurso é de MÚLTIPLA ESCOLHA com ${n} alternativas${cita}${f.tipo === 'misto' ? ', junto com itens Certo/Errado' : ''}${banca ? `, organizada por ${banca}` : ''}. ` +
    `Capriche nas de múltipla escolha: alternativas plausíveis, do mesmo tamanho, com uma única correta. Faça as de Certo/Errado também, como treino extra.`;
}

// Frase curta para o aluno ver.
function resumoDoFormato(f) {
  if (!f) return '';
  const base = f.tipo === 'certo_errado' ? 'Certo/Errado' : f.tipo === 'misto' ? 'múltipla escolha e Certo/Errado' : `múltipla escolha com ${f.alternativas || 5} alternativas`;
  return base + (f.penalidade ? ', item errado anula um certo' : '') + (f.discursiva ? ', com prova discursiva' : '');
}

module.exports = { SCHEMA_FORMATO, REGRA_FORMATO, normalizarFormato, instrucaoDoFormato, resumoDoFormato };
