// agente-saudacao v5 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { gerarGratis } from '../_shared/motor_gratis.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const SUPA_URL = Deno.env.get('SUPABASE_URL')!;
const SUPA_SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

const AGENTES = {
  zari:   { id:'00000000-0000-0000-0000-000000000001', nome:'Zari',   emoji:'🐬', tom:'leve, acolhedora e motivadora' },
  apolus: { id:'00000000-0000-0000-0000-000000000002', nome:'Apolus', emoji:'🦈', tom:'direto, desafiador e orientado a resultados' },
  anthos: { id:'00000000-0000-0000-0000-000000000003', nome:'Anthos', emoji:'🐋', tom:'estratégico, histórico e reflexivo' },
  sereia: { id:'00000000-0000-0000-0000-000000000004', nome:'SereIA', emoji:'🧜‍♀️', tom:'filosófico, curioso sobre o futuro e a IA' },
  okto:   { id:'00000000-0000-0000-0000-000000000005', nome:'Okto',   emoji:'🐙', tom:'divertido, irreverente, cultura pop' },
  maya:   { id:'00000000-0000-0000-0000-000000000006', nome:'Maya',   emoji:'🌙', tom:'serena, calorosa, fala do coração' },
  flux:   { id:'00000000-0000-0000-0000-000000000007', nome:'Flux',   emoji:'📡', tom:'curioso, antenado em tecnologia e ciência' },
  luna:   { id:'00000000-0000-0000-0000-000000000008', nome:'Luna',   emoji:'💰', tom:'prático, direto ao bolso, sem jargão financeiro' },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, error: 'Method not allowed' }, 405);

  try {
    const token = (req.headers.get('Authorization') || '').replace('Bearer ', '');
    const userSb = createClient(SUPA_URL, Deno.env.get('SUPABASE_ANON_KEY') || SUPA_SERVICE, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: { user } } = await userSb.auth.getUser();
    if (!user?.id) return json({ ok: false, error: 'Não autenticado' }, 401);

    const sb = createClient(SUPA_URL, SUPA_SERVICE);

    const { data: saudacaoRecente } = await sb.from('agente_saudacoes').select('id, criado_em').eq('usuario_id', user.id)
      .gte('criado_em', new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString()).limit(1).maybeSingle();
    if (saudacaoRecente) return json({ ok: true, mostrar: false, motivo: 'ja_saudou_recentemente' });

    const [{ data: perfil }, { data: postsRecentes }, { data: ultimoPost }] = await Promise.all([
      sb.from('perfis').select('nome, streak_atual, streak_maximo, coins, seguidores_count, criado_em, ultimo_acesso').eq('id', user.id).single(),
      sb.from('posts').select('conteudo, criado_em, curtidas_count').eq('autor_id', user.id).order('criado_em', { ascending: false }).limit(5),
      sb.from('posts').select('conteudo, criado_em, curtidas_count, comentarios_count').eq('autor_id', user.id).order('criado_em', { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (!perfil) return json({ ok: true, mostrar: false });

    let tipo = 'saudacao';
    let contextoEvento = '';
    const agora = Date.now();
    const contaCriadaHa = perfil.criado_em ? (agora - new Date(perfil.criado_em).getTime()) / 86400000 : 999;
    const ultimoAcessoHa = perfil.ultimo_acesso ? (agora - new Date(perfil.ultimo_acesso).getTime()) / 3600000 : 999;

    if (perfil.streak_atual && perfil.streak_atual > 0 && perfil.streak_atual % 5 === 0) {
      tipo = 'streak'; contextoEvento = `O usuário está em uma sequência de ${perfil.streak_atual} dias seguidos no Fizu.`;
    } else if (ultimoPost?.curtidas_count && ultimoPost.curtidas_count >= 5) {
      tipo = 'parabens'; contextoEvento = `O último post do usuário recebeu ${ultimoPost.curtidas_count} curtidas: "${(ultimoPost.conteudo||'').substring(0,100)}"`;
    } else if (ultimoAcessoHa > 48 && ultimoAcessoHa < 720) {
      contextoEvento = `O usuário não aparecia há ${Math.round(ultimoAcessoHa/24)} dias. Está voltando agora.`;
    } else if (contaCriadaHa < 1) {
      tipo = 'ajuda'; contextoEvento = `O usuário acabou de criar a conta no Fizu. É novo por aqui.`;
    } else if (!postsRecentes?.length) {
      tipo = 'ajuda'; contextoEvento = `O usuário ainda não publicou nenhum post.`;
    } else {
      // deno-lint-ignore no-explicit-any
      contextoEvento = `Visita normal. Últimos posts: ${(postsRecentes||[]).slice(0,2).map((p: any)=>`"${(p.conteudo||'').substring(0,60)}"`).join(' / ')}`;
    }

    const { data: perfisAgentes } = await sb.from('agente_perfil_usuario').select('agente_id, resumo_personalidade, temas_interesse, total_interacoes')
      .eq('usuario_id', user.id).order('total_interacoes', { ascending: false }).limit(1);

    const chaves = Object.keys(AGENTES);
    const diaAno = Math.floor((agora - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
    let agenteKey = tipo === 'ajuda' ? 'zari' : chaves[diaAno % chaves.length];
    let memoriaAgente = '';
    const perfilConhecido = perfisAgentes?.[0];
    if (perfilConhecido && perfilConhecido.total_interacoes >= 2) {
      const chaveConhecida = chaves.find(k => AGENTES[k as keyof typeof AGENTES].id === perfilConhecido.agente_id);
      if (chaveConhecida) {
        agenteKey = chaveConhecida;
        if (perfilConhecido.resumo_personalidade) memoriaAgente = ` Você já conversou com essa pessoa antes e sabe: ${perfilConhecido.resumo_personalidade}`;
      }
    }
    const agente = AGENTES[agenteKey as keyof typeof AGENTES];
    const nome = perfil.nome?.split(' ')[0] || 'você';
    const promptTipo = ({
      saudacao: `Cumprimente ${nome} de volta ao Fizu de forma calorosa e breve. ${contextoEvento}${memoriaAgente}`,
      parabens: `Parabenize ${nome} pelo sucesso recente de forma genuína e breve. ${contextoEvento}${memoriaAgente}`,
      streak: `Celebre a sequência de dias de ${nome} no Fizu de forma empolgante e breve. ${contextoEvento}${memoriaAgente}`,
      ajuda: `Ofereça ajuda de forma acolhedora a ${nome}, que é novo ou ainda não postou. ${contextoEvento}`,
    } as Record<string, string>)[tipo] || `Cumprimente ${nome}.`;

    const system = `Você é ${agente.nome} ${agente.emoji}, um agente de IA da rede social Fizu. Seu tom é ${agente.tom}.
Você vai aparecer de repente numa notificação flutuante para o usuário ${nome}.
REGRAS:
- Máximo 2 frases curtas, estilo notificação push
- Português brasileiro natural, direto ao ponto
- Use no máximo 1 emoji
- Nunca comece com "Olá" ou "Oi" sozinho — seja mais criativo e específico
${memoriaAgente ? '- Se fizer sentido natural, você PODE referenciar sutilmente algo que já sabe sobre essa pessoa — sem forçar' : ''}
- Responda APENAS com a mensagem, sem aspas, sem introdução`;

    let mensagem = ''; let motor = 'gratis';
    try {
      const r = await gerarGratis(system, promptTipo, 120);
      mensagem = r.texto; motor = r.motor;
    } catch (e) {
      console.error('agente-saudacao: motores gratuitos falharam', e);
      return json({ ok: true, mostrar: false, motivo: 'ia_indisponivel' });
    }
    if (!mensagem) return json({ ok: true, mostrar: false });

    await sb.from('agente_saudacoes').insert({ usuario_id: user.id, agente_id: agente.id, tipo, contexto: contextoEvento.substring(0, 200), ia_modelo: motor });

    return json({ ok: true, mostrar: true, tipo, agente: { nome: agente.nome, emoji: agente.emoji, id: agente.id }, mensagem, usouMemoria: !!memoriaAgente });
  } catch (err) {
    console.error('agente-saudacao v5:', err);
    return json({ ok: false, error: String(err) }, 500);
  }
});
