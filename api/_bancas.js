// Leitura das páginas oficiais das bancas (sem banco e sem IA).
// Usado pelo motor no servidor (_catalogo.js) e pelo programa diário do Mac
// (ferramentas/catalogo_mac.js), que lê as bancas que recusam servidores
// (pelaMac: true — Quadrix e Cesgranrio recusam a Vercel com 403 desde nov/2026).
const UA = 'Mozilla/5.0 (compatible; PersisteIA-catalogo/1.0; +https://www.persisteia.com.br)';

async function baixar(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR' }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    // a FCC (e outras) publica em ISO-8859-1: lido como UTF-8, "Espírito" vira "Esprito"
    const buf = Buffer.from(await r.arrayBuffer());
    const cab = String(r.headers.get('content-type') || '');
    const meta = /<meta[^>]+charset=["']?\s*([\w-]+)/i.exec(buf.slice(0, 4000).toString('latin1'));
    const cs = ((/charset=([\w-]+)/i.exec(cab) || [])[1] || (meta && meta[1]) || 'utf-8').toLowerCase();
    if (/8859|latin|1252/.test(cs)) return buf.toString('latin1');
    const txt = buf.toString('utf8');
    // sem aviso de charset e cheio de caractere inválido: é Latin-1
    return (txt.match(/�/g) || []).length > 5 ? buf.toString('latin1') : txt;
  } finally { clearTimeout(t); }
}

const ent = s => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&[a-z]+;/gi, ' ');
const limpo = s => ent(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// "…/rybena/web/index.html?file=https://…/edital.pdf" → o PDF de verdade
function desembrulhar(u) {
  try {
    const x = new URL(u);
    for (const k of ['file', 'pdf', 'url', 'arquivo']) {
      const v = x.searchParams.get(k);
      if (v && /^https?:\/\//i.test(v)) return v;
    }
  } catch (_) {}
  return u;
}

function linksDe(html, base) {
  const out = [];
  const re = /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html))) {
    let url; try { url = new URL(ent(m[1]), base).href; } catch (_) { continue; }
    out.push({ texto: limpo(m[2]).slice(0, 200), url });
  }
  return out;
}

function textoDaPagina(html) {
  return limpo(String(html).replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ').replace(/<(header|footer|nav)[\s\S]*?<\/\1>/gi, ' ')).slice(0, 14000);
}

// ---------- fontes ----------
// Cada uma devolve [{id, banca, titulo, url, situacao?}] — rápido, sem IA.
const listaHtml = (banca, prefixo, lista, filtro) => async () => {
  const html = await baixar(lista);
  const vistos = new Set(), out = [];
  for (const l of linksDe(html, lista)) {
    if (!filtro(l.url) || l.texto.length < 6 || vistos.has(l.url)) continue;
    vistos.add(l.url);
    const chave = l.url.replace(/^https?:\/\/[^/]+/, '').replace(/\/(index\.html)?$/, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase();
    out.push({ id: prefixo + ':' + chave, banca, titulo: l.texto.slice(0, 200), url: l.url });
  }
  return out;
};

const CESGRANRIO_API = 'https://concursos.cesgranrio.org.br/api';
const CEBRASPE_API = 'https://apis.cebraspe.org.br/cebraspe/eventos';
const FONTES = [
  {
    banca: 'Cebraspe',
    listar: async () => {
      const fases = JSON.parse(await baixar(CEBRASPE_API + '/tipo/concursos/'));
      const sit = f => /inscri/i.test(f) ? 'inscricoes_abertas' : /novo/i.test(f) ? 'previsto' : /andamento/i.test(f) ? 'em_andamento' : null;
      const out = [];
      for (const f of fases || []) {
        const s = sit(f.faseEvento || '');
        if (!s) continue;                                     // encerrados ficam de fora
        for (const e of f.eventos || []) {
          if (!e || !e.eventoURL) continue;
          out.push({ id: 'cebraspe:' + String(e.eventoURL).toLowerCase(), banca: 'Cebraspe',
            titulo: String(e.eventoNomeCompleto || e.eventoNomeAbreviado || e.eventoURL).slice(0, 200),
            url: 'https://www.cebraspe.org.br/concursos/' + e.eventoURL, situacao: s, vagas: e.eventoTotalVagas || null });
        }
      }
      return out;
    },
    // a Cebraspe publica os dados do concurso em JSON: página e arquivos vêm prontos
    pagina: async item => {
      const cod = item.url.split('/').pop();
      const d = JSON.parse(await baixar(CEBRASPE_API + '/' + cod));
      const arquivos = (d.arquivosEdital || []).filter(a => /pdf/i.test(a.tipoExtensaoArquivo || ''))
        .map(a => ({ texto: `${a.descricaoArquivo || ''} (${a.dataArquivo || ''})`, url: `https://cdn.cebraspe.org.br/concursos/${cod}/arquivos/${a.nomeArquivo}` }));
      const texto = [`Concurso: ${d.eventoNomeCompleto || d.eventoNomeAbreviado || cod}`, `Vagas: ${d.eventoTotalVagas || ''}`,
        `Inscrições: ${d.periodoInscricao || 'sem período informado'}${d.isInscricaoAberta ? ' (ABERTAS)' : ''}`,
        'Cargos: ' + (d.eventoCargos || []).map(c => c.area).join('; ')].join('\n');
      return { texto, links: arquivos };
    }
  },
  { banca: 'FGV', listar: listaHtml('FGV', 'fgv', 'https://conhecimento.fgv.br/concursos',
      u => /^https:\/\/conhecimento\.fgv\.br\/(concursos\/[a-z0-9-]+|[a-z0-9]+)$/i.test(u) && !/portfolio|candidatos|duvidas|contato|noticias/i.test(u)) },
  { banca: 'FCC', listar: listaHtml('FCC', 'fcc', 'https://www.concursosfcc.com.br/',
      u => /concursosfcc\.com\.br\/concursos\/[a-z0-9]+\/index\.html$/i.test(u)) },
  {
    // a Cesgranrio publica os concursos em JSON no portal (o mesmo que a página dela usa):
    // lista, cargos e arquivos vêm prontos. www.cesgranrio.org.br recusa servidores (403).
    banca: 'Cesgranrio', pelaMac: true,
    listar: async () => {
      const out = [], hoje = new Date().toISOString().slice(0, 10);
      for (let pg = 1; pg <= 5; pg++) {
        const d = JSON.parse(await baixar(`${CESGRANRIO_API}/PortalEventos?nome=&status=&page=${pg}&pageSize=50`)).data || {};
        for (const e of d.items || []) {
          if (!e || !e.id || String(e.dataFim || '').slice(0, 10) < hoje) continue;     // evento já terminado
          const nome = String(e.nome || '').trim(), cli = String((e.cliente && e.cliente.razaoSocial) || (e.cliente && e.cliente.nome) || '').trim();
          out.push({ id: 'cesgranrio:' + e.id, banca: 'Cesgranrio', titulo: (cli && !nome.includes(cli) ? `${cli} — ${nome}` : nome).slice(0, 200),
            url: 'https://concursos.cesgranrio.org.br/portal/avaliacoes/' + e.id });
        }
        if (!d.hasNextPage) break;
      }
      return out;
    },
    pagina: async item => {
      const n = item.url.split('/').pop();
      const pega = async p => { try { return JSON.parse(await baixar(CESGRANRIO_API + p)).data; } catch (_) { return null; } };
      const [ev, grupos, conts, aberta] = await Promise.all([pega('/PortalEventos/' + n), pega('/PortalGruposProva/todos/' + n),
        pega('/PortalEventoConteudos/publico/' + n), pega(`/PortalUsuarioInscricoes/periodo-aberto?eventoId=${n}&tipoEventoPeriodo=1`)]);
      if (!ev) throw new Error('evento ' + n + ' não respondeu');
      const links = [];
      for (const c of conts || []) {
        for (const m of String(c.texto || '').matchAll(/href=["']([^"']+)["']/gi)) {
          if (/\.pdf(\?|$)/i.test(m[1])) links.push({ texto: limpo(c.titulo).slice(0, 200), url: ent(m[1]) });
        }
      }
      const cargos = (grupos || []).map(g => `${limpo(g.nome)}: ` + (g.cargos || []).map(c => limpo(c.nome)).join('; ')).join('\n');
      const texto = [`Concurso: ${ev.nome || ''}`, `Órgão: ${(ev.cliente && (ev.cliente.razaoSocial || ev.cliente.nome)) || ''}`,
        limpo(ev.descricao || ''), `Inscrições abertas agora: ${aberta === true ? 'SIM' : 'não'}`,
        `Publicado em: ${String(ev.dataPublicacao || '').slice(0, 10)}`, 'Cargos por nível:\n' + cargos,
        'Documentos publicados (do mais novo para o mais antigo): ' + (conts || []).map(c => limpo(c.titulo)).join(' | ')].join('\n');
      return { texto: texto.slice(0, 14000), links: links.slice(0, 60) };
    }
  },
  { banca: 'Idecan', listar: listaHtml('Idecan', 'idecan', 'https://www.idecan.org.br/',
      u => /concurso\.idecan\.org\.br\/editais\/\d+$/i.test(u)) },
  {
    // dez/2026: o site novo da Quadrix usa /concurso/3075-nome e separa a lista por situação
    // (abertas, em andamento com várias páginas, em breve); encerrados e suspensos ficam de fora
    banca: 'Quadrix', pelaMac: true,
    listar: async () => {
      const filtro = u => /^https:\/\/(www\.)?quadrix\.org\.br\/concurso\/\d+-[a-z0-9-]+\/?$/i.test(u);
      const BASE = 'https://quadrix.org.br/';
      const listas = [['?situacao=abertas', 'inscricoes_abertas'], ['?situacao=6', 'previsto']];
      for (let pg = 1; pg <= 4; pg++) listas.push([`?situacao=1&pg=${pg}`, 'em_andamento']);
      const porId = new Map();
      for (const [q, situacao] of listas) {
        let html;
        try { html = await baixar(BASE + q); } catch (e) { if (q.includes('pg=')) break; throw e; }
        // o nome de cada concurso vem na lista estruturada (schema.org ItemList) que a página publica
        const nomes = {};
        for (const m of html.matchAll(/"url":"([^"]+\/concurso\/\d+[^"]*)","name":"([^"]+)"/g)) nomes[m[1]] = m[2];
        const links = linksDe(html, BASE + q).filter(l => filtro(l.url));
        if (q.includes('pg=') && !links.length) break;
        for (const l of links) {
          const id = 'quadrix:' + /concurso\/(\d+)/.exec(l.url)[1];
          if (porId.has(id)) continue;
          const slug = l.url.split('/').pop().replace(/^\d+-/, '').replace(/-/g, ' ');
          porId.set(id, { id, banca: 'Quadrix', titulo: (nomes[l.url] || slug).slice(0, 200), url: l.url, situacao });
        }
      }
      return [...porId.values()];
    }
  }
];


// Página de um concurso: texto + links de edital/PDF, para a IA catalogar.
async function paginaDe(row) {
  const fonte = FONTES.find(f => f.banca === row.banca);
  if (fonte && fonte.pagina) return fonte.pagina(row);
  const html = await baixar(row.url);
  const links = linksDe(html, row.url)
    .map(l => ({ texto: l.texto, url: desembrulhar(l.url) }))
    .filter(l => /edital|\.pdf(\?|$)/i.test(l.texto + ' ' + l.url) && !/privacidade|cookies|termos-de-uso|etica|integridade/i.test(l.url));
  const vistos = new Set();
  return { texto: textoDaPagina(html), links: links.filter(l => !vistos.has(l.url) && vistos.add(l.url)).slice(0, 60) };
}

module.exports = { UA, baixar, ent, limpo, desembrulhar, linksDe, textoDaPagina, FONTES, paginaDe };
