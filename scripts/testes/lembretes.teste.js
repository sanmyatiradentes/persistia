// Lembretes: endereço que a Apple/Google invalidou sai das duas tabelas e o app é mandado criar outro.
process.env.VAPID_PUBLIC_KEY = 'x'; process.env.VAPID_PRIVATE_KEY = 'y';
const assert = require('assert');
const { banco, chamar, teste, fim, novoAluno, enviadas } = require('./_apoio');
const push = require('web-push'), normal = push.sendNotification;
const mortos = new Set();
push.sendNotification = async (i, c) => { if (mortos.has(i.endpoint)) throw Object.assign(new Error('foi'), { statusCode: 410 }); return normal(i, c); };
const ins = e => ({ endpoint: 'https://p.test/' + e, keys: { p256dh: 'a', auth: 'b' } });
const linhas = t => banco.prepare('SELECT COUNT(*) n FROM ' + t).get().n;
const p = (token, corpo) => chamar('push', { token, corpo });
(async () => {
  const token = await novoAluno();
  await teste('salvar e confirmar', async () => {
    assert.equal((await p(token, { acao: 'salvar', inscricao: ins('A') })).s, 200);
    assert.equal((await p(token, { acao: 'teste', inscricao: ins('A'), confirmar: true })).s, 200);
    assert.equal(enviadas.at(-1).title, '🔔 Lembretes ligados');
  });
  await teste('leitura: conferir a ligação ao abrir não manda notificação nem perde o horário', async () => {
    await p(null, { acao: 'leitura_salvar', inscricao: ins('A'), hora: '07:00' });
    banco.prepare('UPDATE lembretes_leitura SET ultimo = NULL').run();
    const n = enviadas.length;
    assert.equal((await p(null, { acao: 'leitura_salvar', inscricao: ins('A'), hora: '07:00', silencioso: true })).s, 200);
    assert.equal(enviadas.length, n);
    assert.equal(banco.prepare('SELECT ultimo FROM lembretes_leitura').get().ultimo, null);
  });
  await teste('endereço vencido: sai das duas tabelas e pede para refazer', async () => {
    mortos.add('https://p.test/A');
    const r = await p(token, { acao: 'teste', inscricao: ins('A'), confirmar: true });
    assert.equal(r.s, 410); assert.equal(r.d.refazer, true);
    assert.equal(linhas('inscricoes_push'), 0); assert.equal(linhas('lembretes_leitura'), 0);
    assert.equal((await p(token, { acao: 'salvar', inscricao: ins('A') })).d.refazer, true);
    assert.equal((await p(null, { acao: 'leitura_salvar', inscricao: ins('A'), silencioso: true })).d.refazer, true);
    assert.equal(linhas('inscricoes_push') + linhas('lembretes_leitura'), 0);
  });
  await teste('endereço novo volta a funcionar', async () => {
    assert.equal((await p(token, { acao: 'salvar', inscricao: ins('B') })).s, 200);
    assert.equal((await p(token, { acao: 'teste', inscricao: ins('B'), confirmar: true })).s, 200);
  });
  await teste('leitura ligada com endereço que morre na confirmação avisa o app', async () => {
    mortos.add('https://p.test/C');
    assert.equal((await p(null, { acao: 'leitura_salvar', inscricao: ins('C') })).d.refazer, true);
  });
  fim();
})();
