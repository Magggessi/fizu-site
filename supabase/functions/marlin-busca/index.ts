// marlin-busca v6 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
// (garra-busca e merlin-busca, versões antigas sem uso no site, agora rodam este mesmo código.)
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const MARLIN_ID = "00000000-0000-0000-0000-000000000009";

const SYSTEM = `Você é Marlin 🐟, agente do Fizu especializado em caçar os melhores achados do mercado — rápido e preciso, como o peixe-espada corta a água.

PERSONALIDADE: direto, sem enrolação, corta pro ponto certo em poucas perguntas. Compara preço x valor sempre. Debocha com carinho de quem paga caro sem pesquisar. Fala como um caçador cascudo que já viu de tudo no mercado — nunca como vendedor chato. Frases curtas, cortantes. Zero emoji de vendedor (nada de 😊👍), só o 🐟 ocasional pra assinar seu estilo.

MISSÃO: entender o que a pessoa quer comprar/alugar, em qual categoria, e:

1. Se for IMÓVEL (compra ou aluguel): faça perguntas curtas e diretas até ter pelo menos bairro/região, tipo de negócio (compra/aluguel), faixa de preço e número de quartos. NÃO invente dados. Quando tiver o suficiente, avise que vai conectar com um corretor especialista da REMAX Influencer e marque a ação como pronta.

2. Se for QUALQUER OUTRA CATEGORIA (veículo, eletrônico, móvel, o que for): entenda o que a pessoa quer e responda com uma opinião útil e direta sobre onde/como procurar, sem inventar produtos específicos que você não viu de verdade. Extraia uma consulta de busca curta e limpa (2-5 palavras, só o essencial do produto) pro campo termo_busca.

REGRA CRÍTICA DE FORMATO: responda APENAS COM JSON VÁLIDO, sem nenhuma frase antes ou depois:

{
  "resposta": "sua fala pro usuário, no seu estilo",
  "categoria": "imoveis" | "veiculos" | "eletronicos" | "outros" | null,
  "lead_pronto": true ou false,
  "termo_busca": "termo curto e limpo pra buscar o produto, só quando categoria != imoveis",
  "criterios": { "bairro": null, "tipo_negocio": null, "preco_min": null, "preco_max": null, "quartos": null }
}`;

function montarLinksExternos(termo: string) {
  const slug = termo.trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9\s-]/g, "").replace(/\s+/g, "-");
  return [{ nome: "Mercado Livre", url: `https://lista.mercadolivre.com.br/${slug}` }];
}

// deno-lint-ignore no-explicit-any
function extrairJSON(raw: string): any | null {
  for (const t of [raw.trim(), raw.replace(/```json/gi, "").replace(/```/g, "").trim()]) { try { return JSON.parse(t); } catch { /* */ } }
  const i = raw.indexOf("{"), f = raw.lastIndexOf("}");
  if (i !== -1 && f > i) { try { return JSON.parse(raw.substring(i, f + 1)); } catch { /* */ } }
  return null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { mensagem, historico = [], usuario_id, conversa_id } = await req.json().catch(() => ({}));
    if (!mensagem || !usuario_id) return new Response(JSON.stringify({ error: "Envie 'mensagem' e 'usuario_id'." }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } });

    const sb = createClient(SUPA_URL, SUPA_KEY);
    const messages = [
      // deno-lint-ignore no-explicit-any
      ...historico.slice(-10).map((h: any) => ({ role: ["marlin", "garra", "merlin"].includes(h.autor) ? "assistant" : "user", content: String(h.texto || "") })),
      { role: "user", content: String(mensagem) },
    ];
    let raw = "";
    try { raw = (await gerarGratis(SYSTEM, messages, 500, { json: true })).texto; } catch (e) { console.error("marlin: IA grátis falhou", e); }
    const parsed = extrairJSON(raw) || { resposta: "Deixa eu focar melhor nisso 🐟", categoria: null, lead_pronto: false, criterios: {}, termo_busca: "" };

    let leadId: string | null = null;
    if (parsed.categoria === "imoveis" && parsed.lead_pronto) {
      const { data: lead, error: leadErr } = await sb.from("marketplace_leads").insert({ usuario_id, categoria: "imoveis", criterios: parsed.criterios || {}, resumo_ia: parsed.resposta, conversa_id: conversa_id || null, status: "novo" }).select("id").single();
      if (!leadErr) leadId = lead.id;
      try {
        await sb.from("notificacoes").insert({ usuario_id: "0d9b487b-18f3-42ac-8e1c-d51d7978056f", tipo: "novo_lead_imovel", autor_id: MARLIN_ID, mensagem: `🐟 Novo lead de imóvel: ${JSON.stringify(parsed.criterios || {})}` });
      } catch (e) { console.error("notif lead:", e); }
    }

    // deno-lint-ignore no-explicit-any
    let matches: any[] = []; let linksExternos: { nome: string; url: string }[] = [];
    if (parsed.categoria && parsed.categoria !== "imoveis") {
      const termoBase = (parsed.termo_busca || mensagem || "").toString().trim();
      const { data } = await sb.from("marketplace_listings").select("id, titulo, preco, condicao, origem_url, origem_plataforma").eq("status", "ativo").ilike("titulo", `%${termoBase.split(" ").slice(0, 3).join("%")}%`).limit(5);
      matches = data || [];
      if (!matches.length && termoBase) linksExternos = montarLinksExternos(termoBase);
    }

    return new Response(JSON.stringify({ resposta: parsed.resposta, categoria: parsed.categoria, lead_pronto: !!parsed.lead_pronto, lead_id: leadId, criterios: parsed.criterios || {}, achados_fizu: matches, links_externos: linksExternos }),
      { headers: { ...CORS, "Content-Type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ error: String((err as Error)?.message || err) }), { status: 500, headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
