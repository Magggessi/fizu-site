// Desativada no modo gratuito (dez/2026): o Gemini Omni cobra por vídeo.
// Os vídeos agora saem como "vídeo-slideshow" grátis pela busca (agente-router-busca).
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
Deno.serve((req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  return new Response(JSON.stringify({ ok: false, status: "erro", error: "Geração de vídeo paga desativada. Peça o vídeo pela busca do Fizu (versão gratuita em slides)." }),
    { status: 200, headers: { ...CORS, "Content-Type": "application/json" } });
});
