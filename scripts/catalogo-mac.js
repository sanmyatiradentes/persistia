// Biblioteca de Editais — bancas que recusam o servidor da Vercel (Quadrix, Cesgranrio).
//
// Roda no Mac da Sanmya uma vez por dia (LaunchAgent, ver scripts/instalar-catalogo-mac.sh):
//  1) lê a lista de concursos de cada banca marcada pelaMac em api/_bancas.js (o mesmo
//     código do servidor) e manda para a PersisteIA;
//  2) a PersisteIA responde quais concursos precisam da página (novos ou com mais de 7 dias);
//  3) lê só essas páginas, com pausa entre uma e outra, e manda em lotes pequenos;
//  4) baixa os PDFs que o servidor não alcança (Cesgranrio) e manda em partes.
// Volume de uma pessoa olhando o site: listas + poucas páginas por dia, sem disfarce
// (o programa se identifica como PersisteIA-catalogo).
//
// Uso: node catalogo-mac.js            (envia)
//      node catalogo-mac.js --testar   (só lê as bancas e mostra o resumo, sem enviar)
// Chave: arquivo ~/.persisteia-catalogo/chave (nunca é impressa).
const fs = require('fs');
const os = require('os');
const path = require('path');

const PASTA = path.join(os.homedir(), '.persisteia-catalogo');
const bancas = fs.existsSync(path.join(__dirname, '_bancas.js')) ? require('./_bancas.js') : require('../api/_bancas.js');
const DESTINO = process.env.PERSISTEIA_URL || 'https://www.persisteia.com.br';
const TESTAR = process.argv.includes('--testar');
const espera = ms => new Promise(r => setTimeout(r, ms));
const hora = () => new Date().toLocaleString('pt-BR', { timeZone: 'America/Manaus' });

async function enviar(corpo, chave) {
  const r = await fetch(DESTINO + '/api/catalogo?receber=1', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-chave-catalogo': chave }, body: JSON.stringify(corpo)
  });
  const t = await r.text();
  let d = null; try { d = JSON.parse(t); } catch (_) {}
  if (!r.ok || !d) throw new Error(`PersisteIA respondeu ${r.status}: ${(d && (d.erro + ' ' + (d.detalhe || ''))) || t.slice(0, 160)}`);
  return d;
}

async function main() {
  console.log(`=== ${hora()} Biblioteca de Editais pelo Mac${TESTAR ? ' (teste, sem enviar)' : ''} ===`);
  let chave = '';
  if (!TESTAR) {
    try { chave = fs.readFileSync(path.join(PASTA, 'chave'), 'utf8').trim(); } catch (_) {}
    if (chave.length < 32) { console.log('Sem chave em ~/.persisteia-catalogo/chave: rode o instalador.'); process.exit(1); }
  }
  const listas = {}, porId = new Map();
  for (const f of bancas.FONTES.filter(x => x.pelaMac)) {
    try {
      const itens = await f.listar();
      listas[f.banca] = itens.map(({ id, titulo, url, situacao }) => ({ id, titulo, url, situacao }));
      itens.forEach(it => porId.set(it.id, it));
      console.log(`${f.banca}: ${itens.length} concursos na lista`);
    } catch (e) { console.log(`${f.banca}: não consegui ler a lista (${e.message})`); }
    await espera(2000);
  }
  if (TESTAR) {
    // mostra uma página de cada banca, para conferir a leitura
    for (const f of bancas.FONTES.filter(x => x.pelaMac)) {
      const it = [...porId.values()].find(x => x.banca === f.banca);
      if (!it) continue;
      const p = await bancas.paginaDe(it);
      console.log(`\n${it.titulo}\n${p.texto.slice(0, 400)}\nLinks: ${p.links.length} — ${p.links.slice(0, 3).map(l => l.texto).join(' | ')}`);
    }
    return;
  }
  if (!Object.keys(listas).length) { console.log('Nenhuma lista lida hoje.'); return; }
  const r1 = await enviar({ listas }, chave);
  const precisa = (r1.precisa_pagina || []).filter(id => porId.has(id));
  console.log('Enviado:', JSON.stringify(r1.bancas), `| páginas a ler: ${precisa.length}`);
  let lote = {}, total = { detalhados: 0, falhas: 0, lidas: 0 };
  const despacha = async () => {
    if (!Object.keys(lote).length) return;
    const r = await enviar({ paginas: lote }, chave);
    total.detalhados += r.detalhados || 0; total.falhas += r.falhas || 0;
    lote = {};
  };
  for (const id of precisa.slice(0, 120)) {
    try { lote[id] = await bancas.paginaDe(porId.get(id)); total.lidas++; }
    catch (e) { console.log(`  ${id}: não abriu (${e.message})`); }
    if (Object.keys(lote).length >= 4) await despacha();
    await espera(2500);
  }
  await despacha();
  console.log(`Páginas lidas: ${total.lidas} | catalogadas agora: ${total.detalhados} | falhas: ${total.falhas}`);
  // PDFs que o servidor não consegue baixar (Cesgranrio): o Mac baixa e manda em partes de ~1 MB
  const { precisa_pdf: pdfs = [] } = await enviar({ quais_pdfs: true }, chave);
  let mandados = 0;
  for (const u of pdfs.slice(0, 40)) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': bancas.UA } });
      const buf = Buffer.from(await r.arrayBuffer());
      if (!r.ok || buf.slice(0, 4).toString() !== '%PDF' || buf.length > 18 * 1024 * 1024) { console.log(`  PDF recusado (${r.status}, ${buf.length} bytes)`); continue; }
      const b64 = buf.toString('base64'), TAM = 1000000, tot = Math.ceil(b64.length / TAM);
      for (let k = 0; k < tot; k++) await enviar({ pdf_url: u, parte: k, total: tot, dados: b64.slice(k * TAM, (k + 1) * TAM) }, chave);
      mandados++;
    } catch (e) { console.log(`  PDF não foi: ${e.message}`); }
    await espera(2500);
  }
  if (pdfs.length) console.log(`PDFs enviados: ${mandados} de ${pdfs.length}`);
}

main().catch(e => { console.log('Falhou:', e.message); process.exit(1); });
