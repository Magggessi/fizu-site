// cofre-transcrever-print v4 — visão grátis (Gemini plano gratuito) no lugar do Claude.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { gerarGratisComAnexo } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function baixarComoBase64(url: string): Promise<{ base64: string; mime: string } | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const mime = r.headers.get("content-type") || "image/png";
    const buf = new Uint8Array(await r.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { base64: btoa(bin), mime };
  } catch { return null; }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { imagem_url } = await req.json().catch(() => ({}));
    if (!imagem_url) return json({ ok: false, error: "imagem_url ausente" }, 400);
    const img = await baixarComoBase64(String(imagem_url));
    if (!img) return json({ ok: false, error: "não consegui baixar a imagem" }, 400);
    const { texto, motor } = await gerarGratisComAnexo("Essa é uma captura de tela (print) guardada no Cofre de Memórias de alguém. Transcreva o texto principal legível na imagem (mensagem, post, tweet etc.) da forma mais fiel possível, sem adicionar comentário nenhum. Se houver nome de autor/usuário visível, inclua no início entre colchetes. Se não conseguir ler texto nenhum com confiança, responda apenas com: [sem texto legível]. Responda só com a transcrição, nada mais.", 500, { mime: img.mime, base64: img.base64 });
    // Só confia na transcrição se veio de um motor que realmente viu a imagem
    if (!/anexo/.test(motor) || !texto || texto.includes("[sem texto legível]")) return json({ ok: true, texto: "" });
    return json({ ok: true, texto: texto.substring(0, 1000) });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
