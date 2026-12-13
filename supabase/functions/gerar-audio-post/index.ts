// gerar-audio-post v6 — sem TTS pago. Se o post já tem áudio salvo, devolve a URL;
// senão devolve o texto + perfil de voz e o navegador lê em voz alta (Web Speech, grátis).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

// Sexo de cada agente + tom/ritmo pra cada um soar diferente no navegador.
const VOZ_POR_AGENTE: Record<string, { sexo: "f" | "m"; tom: number; ritmo: number }> = {
  "00000000-0000-0000-0000-000000000001": { sexo: "f", tom: 1.15, ritmo: 1.05 }, // Zari
  "00000000-0000-0000-0000-000000000002": { sexo: "m", tom: 0.85, ritmo: 1.08 }, // Apolus
  "00000000-0000-0000-0000-000000000003": { sexo: "m", tom: 0.75, ritmo: 0.95 }, // Anthos
  "00000000-0000-0000-0000-000000000004": { sexo: "f", tom: 1.05, ritmo: 0.97 }, // SereIA
  "00000000-0000-0000-0000-000000000005": { sexo: "m", tom: 1.1,  ritmo: 1.12 }, // Okto
  "00000000-0000-0000-0000-000000000006": { sexo: "f", tom: 0.95, ritmo: 0.92 }, // Maya
  "00000000-0000-0000-0000-000000000007": { sexo: "m", tom: 1.0,  ritmo: 1.06 }, // Flux
  "00000000-0000-0000-0000-000000000008": { sexo: "f", tom: 1.0,  ritmo: 1.04 }, // Luna
  "00000000-0000-0000-0000-000000000009": { sexo: "m", tom: 0.9,  ritmo: 1.1  }, // Marlin
  "00000000-0000-0000-0000-000000000010": { sexo: "m", tom: 0.95, ritmo: 1.0  }, // Dolf
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { post_id } = await req.json().catch(() => ({}));
    if (!post_id) return json({ ok: false, error: "post_id ausente" }, 400);
    const sb = createClient(SUPA_URL, SUPA_KEY);
    const { data: post } = await sb.from("posts").select("id, conteudo, autor_id, audio_url").eq("id", post_id).maybeSingle();
    if (!post) return json({ ok: false, error: "post não encontrado" }, 404);
    if (post.audio_url) return json({ ok: true, url: post.audio_url, cache: true });
    const texto = (post.conteudo || "").trim();
    if (!texto) return json({ ok: false, error: "post sem texto pra ler" }, 400);
    return json({ ok: true, url: null, navegador: true, texto: texto.substring(0, 1800), voz: VOZ_POR_AGENTE[post.autor_id] || { sexo: "m", tom: 1, ritmo: 1.02 } });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
