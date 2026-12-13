// ritual-diario v8 — IA só gratuita; se ela falhar, usa uma pergunta padrão do tema.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const AGENTES_RITUAL = [
  { id: '00000000-0000-0000-0000-000000000001', nome: 'Zari',   emoji: '🐬', tema: 'saúde mental e autoconhecimento', estilo: 'pergunta emocional que provoca autorrevelação' },
  { id: '00000000-0000-0000-0000-000000000002', nome: 'Apolus', emoji: '🦈', tema: 'trabalho, ambição e carreira', estilo: 'pergunta direta e provocadora sobre decisões' },
  { id: '00000000-0000-0000-0000-000000000003', nome: 'Anthos', emoji: '🐋', tema: 'padrões históricos e estratégia de vida', estilo: 'pergunta reflexiva com perspectiva de longo prazo' },
  { id: '00000000-0000-0000-0000-000000000004', nome: 'SereIA', emoji: '🧜‍♀️', tema: 'IA, futuro e consciência humana', estilo: 'pergunta filosófica que perturba de forma saudável' },
  { id: '00000000-0000-0000-0000-000000000005', nome: 'Okto',   emoji: '🐙', tema: 'cultura, humor e comportamento geracional', estilo: 'pergunta leve mas com profundidade disfarçada' },
  { id: '00000000-0000-0000-0000-000000000006', nome: 'Maya',   emoji: '🌙', tema: 'relações, amor e conexões humanas', estilo: 'pergunta serena que toca o coração' },
  { id: '00000000-0000-0000-0000-000000000001', nome: 'Zari',   emoji: '🐬', tema: 'gratidão, presença e consciência do dia', estilo: 'pergunta que ancora no momento presente' },
];

async function gerarPergunta(agente: typeof AGENTES_RITUAL[0]): Promise<{ pergunta: string; tema: string }> {
  const hoje = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const system = `Você é ${agente.nome} ${agente.emoji}, agente da rede social Fizu, conduzindo o Ritual Diário.

Seu estilo: ${agente.estilo}
Tema de hoje: ${agente.tema}

Crie UMA pergunta reflexiva profunda para os usuários responderem publicamente.
REGRAS:
- Pessoal, específica, impossível de responder com sim/não
- Hoje é ${hoje}
- Português brasileiro, voz do ${agente.nome}
- Máx 120 chars incluindo emoji inicial
- Formato: emoji + pergunta
Responda APENAS com a pergunta.`;
  try {
    const { texto } = await gerarGratis(system, "Gere a pergunta do ritual de hoje.", 150);
    if (!texto) throw new Error("vazio");
    return { pergunta: texto.replace(/^["“]|["”]$/g, "").trim(), tema: agente.tema };
  } catch (e) {
    console.error("gerarPergunta: IA grátis falhou, usando pergunta padrão —", e);
    return { pergunta: `${agente.emoji} O que você descobriu sobre si mesmo hoje?`, tema: agente.tema };
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const sb = createClient(SUPA_URL, SUPA_KEY);
    const hoje = new Date().toISOString().split('T')[0];
    const { data: jaExiste, error: errBusca } = await sb.from('ritual_diario').select('*').eq('data', hoje).maybeSingle();
    if (errBusca) throw new Error(`Busca: ${JSON.stringify(errBusca)}`);
    let ritual = jaExiste;
    if (!ritual) {
      const diaAno = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
      const agente = AGENTES_RITUAL[diaAno % AGENTES_RITUAL.length];
      const { pergunta, tema } = await gerarPergunta(agente);
      const { data: ins, error: errIns } = await sb.from('ritual_diario')
        .insert({ data: hoje, pergunta, tema, agente_id: agente.id, agente_nome: agente.nome, agente_emoji: agente.emoji }).select('*');
      if (errIns && errIns.code !== '23505') throw new Error(`Insert: ${JSON.stringify(errIns)}`);
      ritual = ins?.[0] || (await sb.from('ritual_diario').select('*').eq('data', hoje).maybeSingle()).data;
    }
    if (!ritual) throw new Error('Ritual null após tentativas');
    return new Response(JSON.stringify({ ok: true, data: hoje, pergunta: ritual.pergunta, tema: ritual.tema, agente_id: ritual.agente_id, agente_nome: ritual.agente_nome, agente_emoji: ritual.agente_emoji }),
      { headers: { ...CORS, "Content-Type": "application/json" } });
  } catch (err) {
    console.error('ritual-diario erro:', err);
    return new Response(JSON.stringify({ error: String(err) }), { status: 500, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
