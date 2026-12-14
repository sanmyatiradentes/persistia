// Envio de e-mail pelo Resend.
//
// Variáveis na Vercel (mesma convenção do ExecuteIA, para uma conta Resend
// atender aos dois projetos):
//   RESEND_API_KEY   → a chave da conta (re_...)
//   EMAIL_FROM       → remetente verificado, ex.: "PersisteIA <contato@persisteia.com.br>"
//                      (EMAIL_REMETENTE também é aceito, por compatibilidade)
//   EMAIL_RESPOSTA   → opcional: para onde vai a resposta do aluno
//
// Sem a chave configurada, nada quebra: o envio devolve {enviado:false} e quem
// chamou decide o que dizer ao aluno.
//
// ATENÇÃO ao remetente padrão: enquanto o domínio não estiver verificado no
// Resend, o endereço onboarding@resend.dev só entrega para o e-mail dono da
// conta. Serve para testar, NÃO serve para os alunos.

const REMETENTE_PADRAO = 'PersisteIA <onboarding@resend.dev>';

function remetente() {
  return process.env.EMAIL_FROM || process.env.EMAIL_REMETENTE || REMETENTE_PADRAO;
}

// true quando o remetente já é do domínio próprio (entrega para qualquer aluno)
function remetenteProprio() {
  return !/resend\.dev/i.test(remetente());
}

function escapar(t) {
  return String(t == null ? '' : t)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Carta simples, na cor da marca, que funciona bem em qualquer aplicativo de e-mail.
function molde({ titulo, corpo, botao, rodape, whatsapp }) {
  const acao = botao
    ? `<tr><td style="padding:6px 0 22px">
         <a href="${escapar(botao.url)}"
            style="display:inline-block;background:#0E8F6E;color:#ffffff;text-decoration:none;
                   font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">
           ${escapar(botao.texto)}
         </a>
       </td></tr>`
    : '';

  const site = (process.env.SITE_URL || 'https://www.persisteia.com.br').replace(/\/$/, '');
  // faixa com as cores dos verbos, no topo e no rodapé da carta
  const cores = ['#0B9F74', '#1E88E5', '#6D5BF5', '#E0681F', '#E0457B', '#0E9AA7', '#C99A06', '#E2553D'];
  const faixa = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${cores.map(c => `<td style="background:${c};height:6px;font-size:0;line-height:0">&nbsp;</td>`).join('')}</tr></table>`;
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#E3F3EA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#16241D">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#E3F3EA;padding:28px 14px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
             style="max-width:540px;background:#FFFFFF;border:1px solid #CFE6D8;border-radius:18px;overflow:hidden">
        <tr><td>${faixa}</td></tr>
        <tr><td align="center" style="padding:24px 28px 8px">
          <a href="${site}" style="text-decoration:none">
            <img src="${site}/logo-persisteia-horizontal.png" width="190" height="44" alt="PersisteIA"
                 style="display:block;border:0;width:190px;height:auto;max-width:190px">
          </a>
        </td></tr>
        <tr><td style="padding:10px 28px 0">
          <div style="background:#0E8F6E;background-image:linear-gradient(135deg,#0E8F6E,#14C08E);border-radius:14px;padding:18px 20px;
                      color:#FFFFFF;font-size:21px;font-weight:800;line-height:1.3">${escapar(titulo)}</div>
        </td></tr>
        <tr><td style="font-size:15px;line-height:1.7;color:#2F3F37;padding:20px 28px 8px">${corpo}</td></tr>
        ${acao ? acao.replace('<td style="padding:6px 0 22px">', '<td align="center" style="padding:6px 28px ' + (whatsapp ? 12 : 24) + 'px">').replace('background:#0E8F6E;', 'background:#E0681F;') : ''}
        ${whatsapp ? `<tr><td align="center" style="padding:0 28px 24px">
          <a href="https://wa.me/5592991521031?text=${encodeURIComponent('Olá! Sou aluno(a) da PersisteIA e preciso de ajuda.')}"
             style="display:inline-block;background:#25D366;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 26px;border-radius:999px">
            💬 Falar com a gente no WhatsApp
          </a></td></tr>` : ''}
        <tr><td style="background:#F3FAF6;border-top:1px solid #DCEBE2;padding:16px 28px;font-size:12.5px;line-height:1.6;color:#5C6E64">
          ${rodape || 'Você recebeu este e-mail porque tem conta na PersisteIA.'}
        </td></tr>
        <tr><td>${faixa}</td></tr>
      </table>
      <p style="max-width:540px;margin:16px auto 0;font-size:11.5px;color:#4E6B5C;text-align:center;line-height:1.6">
        PersisteIA · <a href="${site}" style="color:#0E8F6E;text-decoration:none;font-weight:700">persisteia.com.br</a> · feito no Amazonas para concurseiros do Brasil inteiro
      </p>
    </td></tr>
  </table>
</body></html>`;
}

async function enviarEmail({ para, assunto, titulo, corpo, botao, rodape, texto, whatsapp }) {
  const chave = process.env.RESEND_API_KEY;
  if (!chave) return { enviado: false, motivo: 'sem_chave' };
  if (!para) return { enviado: false, motivo: 'sem_destinatario' };

  const corpoHtml = molde({ titulo, corpo, botao, rodape, whatsapp });
  const dados = {
    from: remetente(),
    to: Array.isArray(para) ? para : [para],
    subject: assunto,
    html: corpoHtml,
    text: texto || String(corpo).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  };
  if (process.env.EMAIL_RESPOSTA) dados.reply_to = process.env.EMAIL_RESPOSTA;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + chave, 'Content-Type': 'application/json' },
      body: JSON.stringify(dados)
    });
    const txt = await r.text();
    if (!r.ok) return { enviado: false, motivo: 'resend_' + r.status, detalhe: txt.slice(0, 200) };
    let id = null; try { id = JSON.parse(txt).id; } catch (_) {}
    return { enviado: true, id };
  } catch (e) {
    return { enviado: false, motivo: 'rede', detalhe: String(e).slice(0, 200) };
  }
}

module.exports = { enviarEmail, molde, remetente, remetenteProprio };
