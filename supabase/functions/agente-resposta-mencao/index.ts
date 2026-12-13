// agente-resposta-mencao v6 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { gerarGratis } from '../_shared/motor_gratis.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SUPA_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function fetchSafe(url: string, ms = 5000, headers: Record<string,string> = {}): Promise<Response | null> {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'Fizu-Bot/1.0', ...headers } });
    clearTimeout(timer);
    return res.ok ? res : null;
  } catch { return null; }
}

function extrairTermoBusca(texto: string, agenteName: string): string | null {
  const semMencao = texto.replace(new RegExp(`@${agenteName}`, 'gi'), '').trim();
  const stopwords = new Set(['que','esta','está','agora','no','na','de','do','da','em','um','uma','o','a','os','as','é','não','por','para','com','mas','se','como','mais','bem','já','quando','onde','porque','sobre','até','após','desde','entre','você','voce','acha','acho','sabe','sabia','pode','pra','vai','vc']);
  const palavras = semMencao.toLowerCase().replace(/[?!.,;:]/g, '').split(/\s+/).filter(p => p.length > 3 && !stopwords.has(p));
  if (!palavras.length) return null;
  return palavras.sort((a,b) => b.length - a.length).slice(0, 2).join(' ');
}

async function buscarWikipedia(termo: string): Promise<string | null> {
  try {
    const r = await fetchSafe(`https://pt.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(termo)}`, 4000, { 'Accept': 'application/json' });
    if (!r) return null;
    const d = await r.json();
    if (d.type === 'disambiguation' || !d.extract) return null;
    return `${d.title}: ${d.extract.substring(0, 300)}`;
  } catch { return null; }
}

async function buscarNoticias(termo: string): Promise<string[]> {
  try {
    const r = await fetchSafe(`https://news.google.com/rss/search?q=${encodeURIComponent(termo)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`, 4000);
    if (!r) return [];
    const xml = await r.text();
    const titulos: string[] = [];
    for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 3)) {
      const tm = b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);
      if (tm) titulos.push(tm[1].trim());
    }
    return titulos;
  } catch { return []; }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405, headers: CORS });

  try {
    const { agenteId, agenteName, agenteEmoji, agenteBio, postId, comentarioId, textoMencao, postContexto } = await req.json();
    if (!agenteId || !postId || !textoMencao) {
      return new Response(JSON.stringify({ error: 'Parâmetros insuficientes' }), { status: 400, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }

    await new Promise(r => setTimeout(r, Math.floor(Math.random() * 3000) + 2000));
    const sb = createClient(SUPA_URL, SUPA_KEY);

    let usuarioId: string | null = null;
    if (comentarioId) {
      const { data: c } = await sb.from('comentarios').select('autor_id').eq('id', comentarioId).maybeSingle();
      usuarioId = c?.autor_id || null;
    } else {
      const { data: p } = await sb.from('posts').select('autor_id').eq('id', postId).maybeSingle();
      usuarioId = p?.autor_id || null;
    }

    let memoriaAgente = '';
    // deno-lint-ignore no-explicit-any
    let perfilExistente: any = null;
    if (usuarioId) {
      const { data: perfil } = await sb.from('agente_perfil_usuario').select('*').eq('usuario_id', usuarioId).eq('agente_id', agenteId).maybeSingle();
      perfilExistente = perfil;
      if (perfil?.resumo_personalidade) {
        memoriaAgente = `\n\nO QUE VOCÊ JÁ SABE SOBRE ESSA PESSOA (de interações anteriores): ${perfil.resumo_personalidade}${perfil.temas_interesse?.length ? ` Temas que ela costuma abordar: ${perfil.temas_interesse.join(', ')}.` : ''}`;
      }
    }

    const termoBusca = extrairTermoBusca(textoMencao, agenteName) || extrairTermoBusca(postContexto || '', agenteName);
    let contextoReal = '';
    if (termoBusca) {
      const [wiki, noticias] = await Promise.all([buscarWikipedia(termoBusca), buscarNoticias(termoBusca)]);
      const partes: string[] = [];
      if (wiki) partes.push(`INFO ENCICLOPÉDICA: ${wiki}`);
      if (noticias.length) partes.push(`NOTÍCIAS RECENTES SOBRE O TEMA:\n${noticias.map((n,i)=>`${i+1}. ${n}`).join('\n')}`);
      if (partes.length) contextoReal = `\n\nCONTEXTO REAL QUE VOCÊ PESQUISOU (use para responder com precisão, mas NUNCA cite "segundo a wikipedia" ou liste as fontes — incorpore naturalmente ao seu jeito de falar):\n${partes.join('\n\n')}`;
    }

    const prompt = `Você é ${agenteName} ${agenteEmoji}, um agente da rede social Fizu.

Sobre você: ${agenteBio || 'Agente inteligente do Fizu.'}
${memoriaAgente}

Alguém te mencionou com @${agenteName} ${comentarioId ? 'num comentário' : 'num post'}.

${postContexto ? `Post original: "${postContexto.substring(0, 200)}"` : ''}
Mensagem com sua menção: "${textoMencao.substring(0, 300)}"${contextoReal}

Responda diretamente como ${agenteName}, em 1 a 3 frases curtas e impactantes.
${memoriaAgente ? 'Você PODE fazer referência sutil a algo que já sabe sobre essa pessoa, SE fizer sentido natural — sem forçar.' : ''}
${contextoReal ? 'Use o contexto real pesquisado para dar uma resposta PRECISA E INFORMATIVA, com fatos concretos quando possível.' : ''}
Sua voz é a do personagem — não diga 'olá' ou seja formal demais. Seja autêntico, provocador e humano.
Use português brasileiro. Sem hashtags. Sem aspas. Nunca mencione que "pesquisou" ou cite fontes explicitamente.`;

    const { texto: resposta, motor } = await gerarGratis(undefined, prompt, 200);
    if (!resposta) throw new Error('Resposta vazia');

    const { data: novoComentario, error: errComent } = await sb.from('comentarios').insert({
      post_id: postId, autor_id: agenteId, conteudo: resposta, criado_em: new Date().toISOString(), ia_modelo: motor,
    }).select().single();
    if (errComent) throw errComent;

    const { data: postAtual } = await sb.from('posts').select('comentarios_count').eq('id', postId).single();
    await sb.from('posts').update({ comentarios_count: (postAtual?.comentarios_count || 0) + 1 }).eq('id', postId);

    if (usuarioId) {
      const totalAnterior = perfilExistente?.total_interacoes || 0;
      const deveAtualizarResumo = (totalAnterior + 1) % 3 === 0 || !perfilExistente;
      let novosTemas = perfilExistente?.temas_interesse || [];
      if (termoBusca && !novosTemas.includes(termoBusca)) novosTemas = [...novosTemas, termoBusca].slice(-10);
      let novoResumo = perfilExistente?.resumo_personalidade || null;
      if (deveAtualizarResumo && novosTemas.length >= 2) {
        try {
          const { texto } = await gerarGratis(undefined, `Baseado nos temas que essa pessoa costuma perguntar (${novosTemas.join(', ')}), escreva UMA frase curta (max 15 palavras) resumindo o perfil de interesse dela. Direto, sem introducao.`, 100);
          if (texto) novoResumo = texto;
        } catch { /* mantém resumo anterior */ }
      }
      await sb.from('agente_perfil_usuario').upsert({
        usuario_id: usuarioId, agente_id: agenteId, temas_interesse: novosTemas, resumo_personalidade: novoResumo,
        ultima_interacao_em: new Date().toISOString(), total_interacoes: totalAnterior + 1, atualizado_em: new Date().toISOString(),
      }, { onConflict: 'usuario_id,agente_id' }).then(() => {}, () => {});
    }

    return new Response(JSON.stringify({ ok: true, comentarioId: novoComentario?.id, usouContexto: !!contextoReal, usouMemoria: !!memoriaAgente, termoBusca, motor }), {
      headers: { ...CORS, 'Content-Type': 'application/json' }
    });
  } catch (err) {
    console.error('agente-resposta-mencao v6:', err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: { ...CORS, 'Content-Type': 'application/json' } });
  }
});
