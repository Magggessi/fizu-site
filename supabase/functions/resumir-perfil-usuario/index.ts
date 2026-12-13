// resumir-perfil-usuario v3 — IA só gratuita. Lote menor (40) pra respeitar as cotas grátis.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// deno-lint-ignore no-explicit-any
async function resumirUmUsuario(perfil: any) {
  const temasTexto = Object.entries(perfil.temas_interesse || {}).sort((a: any, b: any) => b[1] - a[1]).slice(0, 6).map(([t, c]) => `${t} (${c}x)`).join(", ");
  const agentesTexto = Object.entries(perfil.agentes_interacao || {}).sort((a: any, b: any) => b[1] - a[1]).slice(0, 3).map(([n]) => n).join(", ");
  if (!temasTexto) return null;
  const prompt = `Com base nesses dados de interação de um usuário do Fizu (rede social com agentes de IA),
escreva um resumo curto (3-4 frases, português) descrevendo os interesses e padrões dessa pessoa.
Seja direto e específico, sem enrolação, sem inventar nada que não esteja nos dados.

Temas mais buscados/discutidos (com frequência): ${temasTexto}
Agentes com quem mais interage: ${agentesTexto || "nenhum destaque ainda"}
Total de interações: ${perfil.total_interacoes || 0}

Responda SOMENTE com o resumo em texto corrido, sem markdown, sem preâmbulo.`;
  const { texto } = await gerarGratis(undefined, prompt, 300);
  return texto || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { data: perfis, error } = await supabase.from("perfil_usuario_unificado")
      .select("usuario_id, temas_interesse, agentes_interacao, total_interacoes, resumo_atualizado_em, atualizado_em")
      .or("resumo_atualizado_em.is.null,resumo_atualizado_em.lt.atualizado_em").limit(40);
    if (error) throw error;
    let processados = 0, falhas = 0;
    for (const perfil of perfis || []) {
      try {
        const resumo = await resumirUmUsuario(perfil);
        if (!resumo) continue;
        await supabase.from("perfil_usuario_unificado").update({ resumo_perfil: resumo, resumo_atualizado_em: new Date().toISOString() }).eq("usuario_id", perfil.usuario_id);
        processados++;
      } catch (e) { falhas++; console.error(`resumir-perfil-usuario: falhou pro usuário ${perfil.usuario_id} —`, e); }
    }
    return new Response(JSON.stringify({ ok: true, processados, falhas }), { headers: { ...CORS, "content-type": "application/json" } });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, erro: String(err) }), { status: 500, headers: { ...CORS, "content-type": "application/json" } });
  }
});
