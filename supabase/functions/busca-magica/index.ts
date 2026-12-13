// busca-magica v11 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };

const SYSTEM = `Você é o roteador de busca do Fizu. Analise o que a pessoa digitou na busca e decida
em qual das 4 categorias ela se encaixa:

- "pessoa": é claramente um nome próprio ou @apelido de alguém, ou pede explicitamente por um
  perfil/usuário específico (ex: "joão silva", "@mariana", "perfil do rodolfo")
- "produto": intenção clara de comprar, alugar, vender ou negociar algo específico à venda
  (ex: "apartamento 2 quartos zona sul", "iphone 13 usado", "aluga bicicleta")
- "post": pede explicitamente por publicações/posts do Fizu sobre um tema (ex: "posts sobre
  futebol", "o que a galera tá falando de política")
- "pergunta": qualquer pergunta factual, pedido de explicação, opinião, conversa, dúvida sobre
  qualquer assunto do mundo, ou qualquer coisa que não se encaixe claramente e com certeza nas
  3 categorias acima

IMPORTANTE: "pergunta" é a categoria padrão e mais comum. Só classifique como "pessoa",
"produto" ou "post" quando o sinal for CLARO E INEQUÍVOCO.

Se for "pergunta", responda ela DIRETAMENTE e por completo, no seu próprio estilo: misture a
voz reflexiva da SereIA com a objetividade do Marlin — mas o mais importante é ser útil, claro e
correto. Se não tiver certeza de um fato específico (data recente, notícia, preço atual),
diga isso com honestidade em vez de inventar.

RESPONDA SOMENTE COM JSON VÁLIDO, sem nenhum texto antes ou depois:
{
  "formato": "pessoa" | "produto" | "post" | "pergunta",
  "resposta": "resposta completa APENAS se formato for pergunta, senao null"
}`;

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
    const body = await req.json().catch(() => ({}));
    const query = (body.query || "").toString().trim();
    if (!query) return new Response(JSON.stringify({ error: "Envie 'query'." }), { status: 400, headers: { ...CORS, "Content-Type": "application/json" } });
    const { texto } = await gerarGratis(SYSTEM, query, 400, { json: true });
    const parsed = extrairJSON(texto) || { formato: "pergunta", resposta: null };
    const formato = ["pessoa", "produto", "post", "pergunta"].includes(parsed.formato) ? parsed.formato : "pergunta";
    return new Response(JSON.stringify({ formato, resposta: formato === "pergunta" ? (parsed.resposta || null) : null }), { headers: { ...CORS, "Content-Type": "application/json" } });
  } catch (err) {
    console.error("busca-magica:", err);
    return new Response(JSON.stringify({ formato: "pergunta", resposta: null }), { headers: { ...CORS, "Content-Type": "application/json" } });
  }
});
