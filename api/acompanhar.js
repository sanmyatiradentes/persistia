// Navegador → Central de clientes (erros de tela, páginas, tempo até sair). Ver rastreio.js.
const { alunoDoToken, ehAdmin } = require('./_lib');
module.exports = require('./_acompanha').rotaAcompanhar(async req => {
  const a = await alunoDoToken(req);
  return a && !ehAdmin(a.email) ? a.id : null;
});
