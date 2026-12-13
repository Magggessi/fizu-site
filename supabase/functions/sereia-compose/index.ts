// sereia-compose v6 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function lerConteudoLink(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; FizuBot/1.0)" } });
    if (!r.ok) return null;
    const html = await r.text();
    const titulo = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || "";
    const corpo = html.replace(/<script[\s\S]*?<\/script>/gi, "").replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().substring(0, 1200);
    return `Título da página: ${titulo}\nConteúdo: ${corpo}`;
  } catch { return null; }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  try {
    const { ideia, historico, refinar, postAtual, anexo } = await req.json().catch(() => ({}));
    if (!ideia || String(ideia).trim().length < 2) return json({ ok: false, error: "Descreva sua ideia para a SereIA criar." }, 400);

    const temHistorico = historico && (historico.posts?.length > 0 || historico.bio || historico.biografia);
    let contextoUsuario = "";
    const querRosto = /minha (foto|imagem|cara|rosto|face)|foto minha|imagem minha|com meu rosto|com minha imagem|foto de mim|imagem de mim|me coloca|me coloq/i.test(String(ideia).toLowerCase());
    const fotoUrl = historico?.foto_url || null;
    if (temHistorico) {
      const postsStr = (historico.posts || []).slice(0, 8).map((p: string, i: number) => `${i+1}. "${p}"`).join("\n");
      const comentsStr = (historico.comentarios || []).slice(0, 5).map((c: string) => `"${c}"`).join(", ");
      contextoUsuario = `\n\nCONTEXTO DO USUÁRIO (${historico.nome || "autor"}):\nBio: ${historico.biografia || historico.bio || "Não informada"}\nSeus posts mais populares:\n${postsStr}\n${comentsStr ? `Seus comentários recentes: ${comentsStr}` : ""}`;
    }

    let contextoAnexo = ""; let usarFotoAnexada: string | null = null;
    if (anexo?.tipo === "link" && anexo?.url) {
      const c = await lerConteudoLink(String(anexo.url));
      contextoAnexo = c ? `\n\nO usuário anexou este link, leia e baseie o post no conteúdo real dele:\n${c}` : `\n\nO usuário anexou este link (não consegui ler o conteúdo, use a URL como contexto): ${anexo.url}`;
    } else if (anexo?.tipo === "imagem" && anexo?.url) {
      contextoAnexo = `\n\nO usuário anexou uma foto/vídeo própria. Escreva o post considerando que essa mídia vai junto (não descreva a imagem, apenas escreva um texto que combine com ela).`;
      usarFotoAnexada = String(anexo.url);
    } else if (anexo?.tipo === "documento" && anexo?.nome) {
      contextoAnexo = `\n\nO usuário anexou um documento chamado "${anexo.nome}". Mencione que há um documento anexado se fizer sentido no post.`;
    }

    const imgInstrucao = usarFotoAnexada ? "SKIP"
      : (querRosto && fotoUrl) ? "one-sentence scene description for photo edit using a face reference: describe setting/mood/lighting, person is central subject, photorealistic portrait"
      : "vivid ENGLISH one-sentence photographic scene matching the post, no text in image";

    const system = `Você é a SereIA 🧜‍♀️, a inteligência criativa da rede social Fizu. ${temHistorico ? "Você CONHECE o usuário profundamente através do histórico dele. " : ""}Você CO-CRIA um post junto com o usuário. O texto sai na voz DELE (primeira pessoa).

REGRAS DO POST:
- Português brasileiro, voz natural e humaníssima de quem está postando
- 1 a 4 parágrafos curtos, máx ~400 caracteres no total
- Primeira frase com gancho — para o scroll
- Autêntico e específico ao perfil dessa pessoa${temHistorico ? ", refletindo o estilo e temas que ela já abordou" : ""}
- ZERO hashtags forçadas
- O Fizu valoriza verdade e permanência
${contextoUsuario}${contextoAnexo}

RESPONDA APENAS COM JSON VÁLIDO sem markdown:
{"post":"texto pronto para publicar","imagem_en":"${imgInstrucao}","usa_rosto":${querRosto && fotoUrl ? "true" : "false"}}`;

    const userMsg = refinar && postAtual
      ? `Ideia original: "${String(ideia).substring(0, 400)}"\n\nVersão atual:\n"${String(postAtual).substring(0, 400)}"\n\nCrie uma NOVA abordagem diferente desta.`
      : `Ideia do usuário: "${String(ideia).substring(0, 400)}"\n\nCrie o post ${temHistorico ? `personalizado para ${historico.nome || "ele"} com base no perfil dele` : "no melhor estilo para essa ideia"}.`;

    let raw = "", motor = "gratis";
    try { const r = await gerarGratis(system, userMsg, 800, { json: true }); raw = r.texto; motor = r.motor; }
    catch (err) { return json({ ok: false, error: `IA indisponível`, detalhe: String(err).slice(0, 200) }, 502); }

    let post = "", imagemEn = "", usaRosto = false;
    try {
      const j = JSON.parse(raw.replace(/```json/gi, "").replace(/```/g, "").trim());
      post = (j.post || "").toString().trim(); imagemEn = (j.imagem_en || "").toString().trim(); usaRosto = !!j.usa_rosto;
    } catch {
      const m = raw.match(/"post"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"|\})/);
      if (m) post = m[1].replace(/\\"/g, '"').replace(/\\n/g, "\n").trim(); else if (!raw.trim().startsWith("{")) post = raw;
    }
    if (!post) return json({ ok: false, error: "Não consegui criar o texto. Tente reformular a ideia." }, 422);

    return json({ ok: true, post, imagem_en: usarFotoAnexada ? "" : imagemEn, midia_anexada: usarFotoAnexada, usa_rosto: usaRosto, foto_url: usaRosto ? fotoUrl : null, personalizado: temHistorico, motor });
  } catch (err) {
    return json({ ok: false, error: String(err) }, 500);
  }
});
