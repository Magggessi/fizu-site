// gerar-imagem-ia v7 — só imagem gratuita (Pollinations), guardada no Storage do Fizu.
// Nano Banana (Google, pago) e gpt-image (OpenAI, pago) removidos.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { imagemGratisNoStorage } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function sufixoEstilo(permitirTexto: boolean): string {
  return permitirTexto
    ? "Professional marketing flyer/poster design, clean modern layout, bold legible typography, correct spelling, well-composed hierarchy, high production value."
    : "Editorial photography, cinematic, natural light, no text or words in the image.";
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const { prompt, foto_url, logo_url, permitir_texto } = await req.json().catch(() => ({}));
    if (!prompt || String(prompt).trim().length < 3) return json({ ok: false, error: "prompt vazio" }, 400);
    const permitirTexto = !!permitir_texto;
    let p = String(prompt).substring(0, 600);
    // Sem modelo de edição grátis: rosto/logo de referência viram só descrição no texto.
    if (foto_url) p += ". Portrait of a person as the main subject, photorealistic";
    if (logo_url) p += ". Include a brand logo area in a corner";
    const url = await imagemGratisNoStorage(sb, `${p}. ${sufixoEstilo(permitirTexto)}`, permitirTexto ? 1024 : 1200, permitirTexto ? 1024 : 630);
    return json({ ok: true, url, fonte: "pollinations" });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
