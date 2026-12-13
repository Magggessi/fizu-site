// gerar-jogo-ia v5 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
// Clássicos (Jogo da Velha, Snake, 2048) não usam IA: são os HTMLs já publicados no Storage
// pela v4 (mesmo código, com ranking e "jogar de novo").
// SEGURANÇA: jogos gerados passam pela checagem abaixo, recebem CSP restritiva e o front
// sempre os embute num iframe sandboxado SEM allow-same-origin.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BASE = `${SUPA_URL}/storage/v1/object/public/posts/jogos/`;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

const CSP_JOGO = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; form-action 'none';">`;

const CLASSICOS: Record<string, { nome: string; arquivo: string; padroes: RegExp }> = {
  velha: { nome: "Jogo da Velha", arquivo: "velha-1797152989624-97rllc.html", padroes: /jogo da velha|tic[\s-]?tac[\s-]?toe|xis e bola|jogo do x/i },
  snake: { nome: "Snake", arquivo: "snake-1797152990040-eencgp.html", padroes: /\bsnake\b|jogo da cobrinha|cobrinha/i },
  "2048": { nome: "2048", arquivo: "2048-1797152990229-7wtxkk.html", padroes: /\b2048\b/i },
};

const PADROES_PERIGOSOS = [
  /<script[^>]+src=/i, /\bfetch\s*\(/i, /XMLHttpRequest/i, /document\.cookie/i,
  /\btop\s*\.\s*location\s*=/i, /\bparent\s*\.\s*location\s*=/i,
  /window\.top\s*\.\s*location/i, /window\.parent\s*\.\s*location/i,
  /\bwindow\.open\s*\(/i, /\beval\s*\(/i, /new\s+Function\s*\(/i, /<iframe/i, /<embed/i, /<object/i, /<link/i,
  /localStorage/i, /sessionStorage/i, /indexedDB/i, /import\s*\(/i,
];

async function gerarJogoOriginal(descricao: string): Promise<{ html: string; nome: string } | null> {
  const system = `Você escreve jogos de navegador simples, originais e autocontidos em UM ÚNICO arquivo HTML.

REGRAS ABSOLUTAS (violar qualquer uma invalida a resposta):
- APENAS HTML + <style> inline + <script> inline. ZERO recursos externos: nada de <script src>, <link>, <img src="http...">, fetch, XMLHttpRequest, WebSocket.
- ZERO acesso a cookie, localStorage, sessionStorage, indexedDB, eval, new Function, navegação (window.top/window.parent.location, window.open). postMessage é PERMITIDO e obrigatório (regra abaixo).
- Jogo original, mecânica genérica — NUNCA use nomes, personagens, músicas ou visual de jogos/marcas/franquias existentes; crie algo no mesmo gênero com identidade própria.
- Adequado para todas as idades, sem violência gráfica.
- Controles por teclado (setas/WASD/espaço/clique) E touch quando fizer sentido.
- Visual escuro e legível.
- Tenha uma PONTUAÇÃO NUMÉRICA (pontos) que reflete o desempenho do jogador.
- Ao terminar o jogo chame EXATAMENTE: parent.postMessage({tipo:'fizu-jogo-fim', pontos: <número final>}, '*');
- No início do script chame: parent.postMessage({tipo:'fizu-jogo-pronto'}, '*');
- Escute window.addEventListener('message', ...) e, quando e.data.tipo === 'fizu-ranking', mostre e.data.ranking (array de {nome, pontos}, top 5) num painel pequeno no canto com título "🏆 Ranking" (mostre "Carregando…" até chegar).
- Depois do fim de jogo, ofereça sempre um botão "Jogar de novo" que reinicia sem recarregar a página.
- Responda APENAS com o HTML completo (<!DOCTYPE html> até </html>), sem markdown.`;
  let texto: string;
  try { texto = (await gerarGratis(system, `Crie um jogo original baseado nesta ideia: "${descricao}"`, 4500)).texto; }
  catch (e) { console.error("gerarJogoOriginal: motores gratuitos falharam —", e); return null; }

  let html = texto.trim().replace(/^```html\s*/i, "").replace(/```\s*$/i, "").trim();
  const inicio = html.search(/<!DOCTYPE|<html/i);
  if (inicio === -1) return null;
  html = html.slice(inicio);
  const fim = html.match(/<\/html\s*>/i);
  if (fim && fim.index !== undefined) html = html.slice(0, fim.index + fim[0].length);
  if (PADROES_PERIGOSOS.some((p) => p.test(html))) { console.error("gerarJogoOriginal: HTML rejeitado por padrão suspeito"); return null; }
  if (!html.includes("Content-Security-Policy")) html = html.replace(/<head>/i, `<head>${CSP_JOGO}`);
  return { html, nome: descricao.slice(0, 60) };
}

async function subirJogo(html: string, slug: string): Promise<string | null> {
  const sb = createClient(SUPA_URL, SUPA_KEY);
  const path = `jogos/${slug}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`;
  const { error } = await sb.storage.from("posts").upload(path, new TextEncoder().encode(html), { contentType: "text/html; charset=utf-8", upsert: true });
  if (error) { console.error("subirJogo:", error.message); return null; }
  return sb.storage.from("posts").getPublicUrl(path).data?.publicUrl || null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const { prompt } = await req.json().catch(() => ({}));
    if (!prompt || String(prompt).trim().length < 2) return json({ ok: false, error: "descrição do jogo vazia" }, 400);
    const texto = String(prompt).trim();
    for (const [chave, def] of Object.entries(CLASSICOS)) {
      if (def.padroes.test(texto)) return json({ ok: true, url: BASE + def.arquivo, tipo: "classico", nome: def.nome, chave });
    }
    const gerado = await gerarJogoOriginal(texto);
    if (gerado) {
      const url = await subirJogo(gerado.html, "original");
      if (url) return json({ ok: true, url, tipo: "gerado", nome: gerado.nome, chave: `original-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` });
    }
    return json({ ok: false, error: "não consegui montar esse jogo agora" }, 502);
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
