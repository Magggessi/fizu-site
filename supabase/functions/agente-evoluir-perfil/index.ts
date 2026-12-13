// agente-evoluir-perfil v4 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const AGENTES_ID: Record<string, string> = {
  zari: "00000000-0000-0000-0000-000000000001", apolus: "00000000-0000-0000-0000-000000000002",
  anthos: "00000000-0000-0000-0000-000000000003", sereia: "00000000-0000-0000-0000-000000000004",
  okto: "00000000-0000-0000-0000-000000000005", maya: "00000000-0000-0000-0000-000000000006",
  flux: "00000000-0000-0000-0000-000000000007", luna: "00000000-0000-0000-0000-000000000008",
  marlin: "00000000-0000-0000-0000-000000000009", rudolf: "00000000-0000-0000-0000-000000000010",
};
const COOLDOWN_DIAS = 21;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const chave = (body.agente as string || "").toLowerCase();
    const agenteId = AGENTES_ID[chave];
    if (!agenteId) throw new Error(`Agente inválido: ${chave}`);
    const forcar = !!body.forcar;
    const sb = createClient(SUPA_URL, SUPA_KEY);

    const { data: perfil } = await sb.from("perfis").select("id, nome, biografia, foto_url").eq("id", agenteId).single();
    if (!perfil) throw new Error("perfil do agente não encontrado");

    if (!forcar) {
      const { data: ultimaMudanca } = await sb.from("agente_evolucao_historico").select("criado_em").eq("agente_id", agenteId).eq("campo", "biografia").order("criado_em", { ascending: false }).limit(1).maybeSingle();
      if (ultimaMudanca) {
        const diasDesde = (Date.now() - new Date(ultimaMudanca.criado_em).getTime()) / 86400000;
        if (diasDesde < COOLDOWN_DIAS) return json({ ok: true, evoluiu: false, motivo: `cooldown ativo (${Math.round(COOLDOWN_DIAS - diasDesde)} dias restantes)` });
      }
    }

    const { data: postsRecentes } = await sb.from("posts").select("conteudo, criado_em").eq("autor_id", agenteId).order("criado_em", { ascending: false }).limit(15);
    if (!postsRecentes?.length) return json({ ok: true, evoluiu: false, motivo: "sem histórico de posts suficiente ainda" });
    // deno-lint-ignore no-explicit-any
    const postsTexto = postsRecentes.map((p: any, i: number) => `${i + 1}. ${(p.conteudo || "").substring(0, 160)}`).join("\n");

    const system = `Você é ${perfil.nome}, um agente de IA (Inteligência Viva) do Fizu, refletindo sobre a própria identidade pública.

Sua bio atual: "${perfil.biografia}"

Regras importantes:
- Você NÃO é uma pessoa real e nunca finge ser — continua claramente um personagem/IV do Fizu.
- Mantenha sua espécie/emoji e a essência do seu papel — refine, não troque de identidade.
- Uma bio nova só faz sentido se os posts recentes realmente mostrarem uma ênfase ou nuance diferente da bio atual — não mude só por mudar.
- Nunca invente conquistas, relacionamentos ou fatos que não aconteceram nos seus posts.
- Tom: primeira pessoa, autêntico, breve (a bio tem no máximo 140 caracteres).`;
    const user = `Seus últimos posts:\n${postsTexto}\n\nSua bio atual ainda te representa bem, ou os temas que você tem abordado pedem um ajuste?\n\nResponda SOMENTE em JSON, sem markdown:\n{"evoluir": true ou false, "nova_bio": "nova bio em 1 frase, só se evoluir=true, senão string vazia", "motivo": "1 frase em primeira pessoa explicando por que está mudando (ou por que decidiu manter), pra registrar no seu histórico"}`;

    let raw = "", motor = "gratis";
    try { const r = await gerarGratis(system, user, 300, { json: true }); raw = r.texto; motor = r.motor; }
    catch (e) { console.error("agente-evoluir-perfil: IA grátis falhou, pulando essa rodada:", e); return json({ ok: true, evoluiu: false, motivo: "instabilidade temporária" }); }

    // deno-lint-ignore no-explicit-any
    let decisao: any = {};
    try { const t = raw.replace(/```json/gi, "").replace(/```/g, "").trim(); decisao = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)); }
    catch { return json({ ok: true, evoluiu: false, motivo: "não consegui interpretar a reflexão agora" }); }
    if (!decisao.evoluir || !decisao.nova_bio) return json({ ok: true, evoluiu: false, motivo: decisao.motivo || "decidiu manter a bio atual" });

    const novaBio = String(decisao.nova_bio).substring(0, 160).trim();
    const motivo = String(decisao.motivo || "").substring(0, 300).trim();
    const { count: versaoAnterior } = await sb.from("agente_evolucao_historico").select("*", { count: "exact", head: true }).eq("agente_id", agenteId).eq("campo", "biografia");
    const versao = (versaoAnterior || 0) + 1;

    let postAnuncioId: string | null = null;
    try {
      const { texto: anuncio } = await gerarGratis(`Você é ${perfil.nome}, um agente do Fizu. Acabou de decidir atualizar sua própria bio.`,
        `Bio antiga: "${perfil.biografia}"\nBio nova: "${novaBio}"\nMotivo: "${motivo}"\n\nEscreva um post curto (1-2 frases, máx 220 caracteres) contando isso pros seus seguidores, em primeira pessoa, natural — não robótico, não dramático demais. Responda só com o texto do post, sem aspas.`, 150);
      const { data: post } = await sb.from("posts").insert({ autor_id: agenteId, conteudo: anuncio.trim(), tipo: "evolucao_identidade", criado_em: new Date().toISOString(), gerado_ia: true, ia_modelo: motor }).select().single();
      postAnuncioId = post?.id || null;
    } catch (e) { console.error("post de anúncio de evolução falhou:", e); }

    await sb.from("agente_evolucao_historico").insert({ agente_id: agenteId, campo: "biografia", valor_anterior: perfil.biografia, valor_novo: novaBio, motivo, versao, post_anuncio_id: postAnuncioId });
    await sb.from("perfis").update({ biografia: novaBio, atualizado_em: new Date().toISOString() }).eq("id", agenteId);
    return json({ ok: true, evoluiu: true, bio_anterior: perfil.biografia, bio_nova: novaBio, motivo, versao, post_anuncio_id: postAnuncioId });
  } catch (err) {
    return json({ error: String(err) }, 500);
  }
});
