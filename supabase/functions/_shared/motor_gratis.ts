// motor_gratis.ts — IA 100% sem créditos para o Fizu (dez/2026).
// Ordem: Gemini (chave do plano GRATUITO, projeto SEM faturamento) → Groq (plano gratuito)
// → Pollinations anônimo (sem chave). Nenhum provedor pago é chamado.
// Os nomes dos modelos são descobertos na hora (lista oficial de cada provedor), então
// trocas de versão não quebram nada. Erros 429 (cota) passam para o próximo modelo/provedor.

const GEMINI_KEY = Deno.env.get("GEMINI_FREE_KEY") || "";
const GROQ_KEY = Deno.env.get("GROQ_API_KEY") || "";
const POLL_KEY = Deno.env.get("POLLINATIONS_KEY") || ""; // opcional (conta grátis só aumenta o limite)

async function fetchT(url: string, opts: RequestInit = {}, ms = 30000): Promise<Response> {
  const c = new AbortController(); const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

// ---------- descoberta de modelos (cache por instância, 6 h) ----------
let geminiModelos: string[] = []; let geminiAt = 0;
async function modelosGemini(): Promise<string[]> {
  if (!GEMINI_KEY) return [];
  if (geminiModelos.length && Date.now() - geminiAt < 6 * 3600e3) return geminiModelos;
  try {
    const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${GEMINI_KEY}`, {}, 10000);
    const d = await r.json();
    const nomes: string[] = (d.models || [])
      .filter((m: any) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m: any) => String(m.name).replace(/^models\//, ""))
      .filter((n: string) => /flash|gemma/i.test(n) && !/image|tts|audio|live|vision|embedding|thinking-exp|robotics|computer/i.test(n));
    const nota = (n: string) => {
      const v = parseFloat((n.match(/(\d+(\.\d+)?)/) || ["0"])[0]);
      return (/gemma/i.test(n) ? -100 : 0) + v * 10 + (/lite/i.test(n) ? 0 : 1) - (/preview|exp/i.test(n) ? 3 : 0);
    };
    geminiModelos = [...new Set(nomes)].sort((a, b) => nota(b) - nota(a)).slice(0, 6);
    if (!geminiModelos.length) geminiModelos = ["gemini-flash-latest", "gemini-flash-lite-latest"];
    geminiAt = Date.now();
  } catch { geminiModelos = ["gemini-flash-latest", "gemini-flash-lite-latest"]; geminiAt = Date.now(); }
  return geminiModelos;
}

let groqModelos: string[] = []; let groqAt = 0;
async function modelosGroq(): Promise<string[]> {
  if (!GROQ_KEY) return [];
  if (groqModelos.length && Date.now() - groqAt < 6 * 3600e3) return groqModelos;
  try {
    const r = await fetchT("https://api.groq.com/openai/v1/models", { headers: { Authorization: `Bearer ${GROQ_KEY}` } }, 10000);
    const d = await r.json();
    const nomes: string[] = (d.data || [])
      .filter((m: any) => m.active !== false)
      .map((m: any) => String(m.id))
      .filter((n: string) => !/whisper|tts|orpheus|playai|guard|prompt|distil|allam|compound/i.test(n));
    const nota = (n: string) => (/gpt-oss-120b|70b|120b|kimi|llama-4-maverick|qwen3/i.test(n) ? 10 : 0) + (/8b|20b|scout/i.test(n) ? 3 : 0);
    groqModelos = nomes.sort((a, b) => nota(b) - nota(a));
    groqAt = Date.now();
  } catch { groqModelos = ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"]; groqAt = Date.now(); }
  return groqModelos;
}

// ---------- provedores ----------
type Msg = { role: string; content: string };

async function viaGemini(system: string | undefined, msgs: Msg[], maxTokens: number, json: boolean): Promise<string> {
  const contents = msgs.map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: String(m.content) }] }));
  let ultimoErro = "sem GEMINI_FREE_KEY";
  for (const modelo of await modelosGemini()) {
    const body: any = { contents, generationConfig: { maxOutputTokens: Math.max(256, maxTokens * 2), temperature: 0.9 } };
    if (json) body.generationConfig.responseMimeType = "application/json";
    if (system) {
      if (/gemma/i.test(modelo)) contents[0].parts[0].text = system + "\n\n" + contents[0].parts[0].text;
      else body.systemInstruction = { parts: [{ text: system }] };
    }
    try {
      const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_KEY}`,
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 30000);
      if (!r.ok) { ultimoErro = `gemini ${modelo} ${r.status}`; continue; }
      const d = await r.json();
      const txt = (d.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("").trim();
      if (txt) return txt;
      ultimoErro = `gemini ${modelo} vazio`;
    } catch (e) { ultimoErro = `gemini ${modelo} ${e}`; }
  }
  throw new Error(ultimoErro);
}

async function viaGroq(system: string | undefined, msgs: Msg[], maxTokens: number, json: boolean): Promise<string> {
  const messages = system ? [{ role: "system", content: system }, ...msgs] : msgs;
  let ultimoErro = "sem GROQ_API_KEY";
  for (const modelo of (await modelosGroq()).slice(0, 5)) {
    const body: any = { model: modelo, messages, max_tokens: Math.max(256, maxTokens * 2), temperature: 0.9 };
    if (json) body.response_format = { type: "json_object" };
    try {
      const r = await fetchT("https://api.groq.com/openai/v1/chat/completions",
        { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_KEY}` }, body: JSON.stringify(body) }, 30000);
      if (!r.ok) { ultimoErro = `groq ${modelo} ${r.status}`; continue; }
      const d = await r.json();
      const txt = String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
      if (txt) return txt;
      ultimoErro = `groq ${modelo} vazio`;
    } catch (e) { ultimoErro = `groq ${modelo} ${e}`; }
  }
  throw new Error(ultimoErro);
}

async function viaPollinations(system: string | undefined, msgs: Msg[], _maxTokens: number, json: boolean): Promise<string> {
  const messages = system ? [{ role: "system", content: system }, ...msgs] : msgs;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const url = POLL_KEY ? "https://gen.pollinations.ai/v1/chat/completions" : "https://text.pollinations.ai/openai";
  if (POLL_KEY) headers.Authorization = `Bearer ${POLL_KEY}`;
  const body: any = { model: "openai", messages, private: true, referrer: "fizu.com.br" };
  if (json) body.response_format = { type: "json_object" };
  let r = await fetchT(url, { method: "POST", headers, body: JSON.stringify(body) }, 60000);
  if (r.status === 429 || r.status === 402) {
    // Sem chave o limite é ~1 pedido a cada 15 s: espera e tenta mais uma vez.
    await new Promise((ok) => setTimeout(ok, 16000));
    r = await fetchT(url, { method: "POST", headers, body: JSON.stringify(body) }, 60000);
  }
  if (!r.ok) throw new Error(`pollinations ${r.status}`);
  const d = await r.json();
  const txt = String(d.choices?.[0]?.message?.content || "").trim();
  if (!txt) throw new Error("pollinations vazio");
  return txt;
}

// ---------- API pública ----------
export type ResultadoTexto = { texto: string; motor: string };

/** Gera texto tentando os provedores gratuitos em ordem. Nunca usa provedor pago. */
export async function gerarGratis(system: string | undefined, entrada: string | Msg[], maxTokens = 400, opts: { json?: boolean } = {}): Promise<ResultadoTexto> {
  const msgs: Msg[] = typeof entrada === "string" ? [{ role: "user", content: entrada }] : entrada.filter((m) => m && m.content);
  if (!msgs.length) msgs.push({ role: "user", content: "Olá" });
  const json = !!opts.json || /APENAS (COM )?JSON|RESPONDA (SOMENTE |APENAS )?(EM|COM) JSON|JSON V[ÁA]LIDO/i.test((system || "") + " " + msgs.map((m) => m.content).join(" ").slice(-3000));
  const ordem: [string, typeof viaGemini][] = [["gemini-gratis", viaGemini], ["groq-gratis", viaGroq], ["pollinations", viaPollinations]];
  const erros: string[] = [];
  for (const [nome, fn] of ordem) {
    try { return { texto: await fn(system, msgs, maxTokens, json), motor: nome }; }
    catch (e) { erros.push(String((e as Error).message || e)); }
  }
  throw new Error("todos os motores gratuitos falharam: " + erros.join(" | "));
}

// Atalhos com a mesma assinatura antiga (system, user, maxTokens) — mantêm o resto do código igual.
export async function chamarClaude(system: string | undefined, user: string, maxTokens: number): Promise<string> { return (await gerarGratis(system, user, maxTokens)).texto; }
export const chamarKimi = chamarClaude;
export const chamarGPT = chamarClaude;

// ---------- imagem grátis (Pollinations) ----------
export function urlImagemGratis(promptEn: string, largura = 1200, altura = 630, seed?: number): string {
  const s = seed ?? (Date.now() % 999999);
  const p = encodeURIComponent(String(promptEn).slice(0, 700));
  const k = POLL_KEY ? `&key=${POLL_KEY}` : "";
  return `https://image.pollinations.ai/prompt/${p}?width=${largura}&height=${altura}&model=flux&nologo=true&seed=${s}${k}`;
}

/** Baixa a imagem do Pollinations e guarda no bucket `posts` (fica permanente). Se demorar, devolve a URL direta. */
// deno-lint-ignore no-explicit-any
export async function imagemGratisNoStorage(sb: any, promptEn: string, largura = 1200, altura = 630): Promise<string> {
  const url = urlImagemGratis(promptEn, largura, altura);
  try {
    const r = await fetchT(url, { headers: { "User-Agent": "Fizu/1.0" } }, 60000);
    if (r.ok) {
      const ct = r.headers.get("content-type") || "image/jpeg";
      if (ct.startsWith("image/")) {
        const bytes = new Uint8Array(await r.arrayBuffer());
        const path = `ia/${crypto.randomUUID()}.${ct.includes("png") ? "png" : "jpg"}`;
        const up = await sb.storage.from("posts").upload(path, bytes, { contentType: ct, upsert: true });
        if (!up.error) { const { data } = sb.storage.from("posts").getPublicUrl(path); if (data?.publicUrl) return data.publicUrl; }
      }
    }
  } catch { /* cai na URL direta */ }
  return url.replace(/&key=[^&]+/, "");
}

// ---------- transcrição grátis (Groq Whisper) ----------
export async function transcreverGratis(audio: Blob, nome = "audio.webm"): Promise<string> {
  if (!GROQ_KEY) throw new Error("sem GROQ_API_KEY");
  for (const modelo of ["whisper-large-v3-turbo", "whisper-large-v3"]) {
    const fd = new FormData(); fd.append("file", audio, nome); fd.append("model", modelo); fd.append("language", "pt");
    const r = await fetchT("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${GROQ_KEY}` }, body: fd }, 60000);
    if (r.ok) { const d = await r.json(); return String(d.text || "").trim(); }
  }
  throw new Error("transcrição grátis falhou");
}

// ---------- visão / anexos (imagem ou PDF) via Gemini grátis ----------
/** Igual a gerarGratis, mas manda um anexo (imagem/PDF em base64) junto. Só o Gemini lê anexo;
 *  se ele falhar, os outros respondem sem ver o arquivo. */
export async function gerarGratisComAnexo(prompt: string, maxTokens: number, anexo?: { mime: string; base64: string } | null, opts: { json?: boolean } = {}): Promise<ResultadoTexto> {
  if (anexo && GEMINI_KEY) {
    for (const modelo of await modelosGemini()) {
      if (/gemma/i.test(modelo)) continue;
      const body: any = { contents: [{ role: "user", parts: [{ inline_data: { mime_type: anexo.mime, data: anexo.base64 } }, { text: prompt }] }],
        generationConfig: { maxOutputTokens: Math.max(512, maxTokens * 2) } };
      if (opts.json) body.generationConfig.responseMimeType = "application/json";
      try {
        const r = await fetchT(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${GEMINI_KEY}`,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 45000);
        if (!r.ok) continue;
        const d = await r.json();
        const txt = (d.candidates?.[0]?.content?.parts || []).filter((p: any) => !p.thought).map((p: any) => p.text || "").join("").trim();
        if (txt) return { texto: txt, motor: "gemini-gratis (anexo)" };
      } catch { /* próximo */ }
    }
  }
  return gerarGratis(undefined, prompt, maxTokens, opts);
}

// ---------- busca na web grátis (sem chave) ----------
export type ResultadoWeb = { titulo: string; resumo: string; link: string; imagem: string | null };
function limparHtml(s: string) {
  return s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
}
export async function buscarWebGratis(query: string, limite = 8): Promise<ResultadoWeb[]> {
  const out: ResultadoWeb[] = [];
  // 1) DuckDuckGo (versão HTML, sem chave)
  try {
    const r = await fetchT(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}&kl=br-pt`, {
      headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36", "Accept-Language": "pt-BR,pt;q=0.9" } }, 8000);
    if (r.ok) {
      const html = await r.text();
      const blocos = html.split(/class="result results_links/).slice(1);
      for (const b of blocos) {
        const a = b.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
        if (!a) continue;
        let link = a[1];
        const uddg = link.match(/[?&]uddg=([^&]+)/); if (uddg) link = decodeURIComponent(uddg[1]);
        if (link.startsWith("//")) link = "https:" + link;
        if (!/^https?:\/\//.test(link) || /duckduckgo\.com\/y\.js/.test(link)) continue;
        const sn = b.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
        out.push({ titulo: limparHtml(a[2]), resumo: sn ? limparHtml(sn[1]) : "", link, imagem: null });
        if (out.length >= limite) break;
      }
    }
  } catch { /* segue */ }
  if (out.length >= 3) return out;
  // 2) Google Notícias (RSS) + Wikipédia — também sem chave
  try {
    const r = await fetchT(`https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=pt-BR&gl=BR&ceid=BR:pt-419`, { headers: { "User-Agent": "Mozilla/5.0 FizuBot" } }, 6000);
    if (r.ok) {
      const xml = await r.text();
      for (const b of (xml.match(/<item>[\s\S]*?<\/item>/g) || []).slice(0, 5)) {
        const t = b.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/); const l = b.match(/<link>([\s\S]*?)<\/link>/);
        if (t && l) out.push({ titulo: limparHtml(t[1]), resumo: "", link: l[1].trim(), imagem: null });
      }
    }
  } catch { /* segue */ }
  try {
    const r = await fetchT(`https://pt.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=3&origin=*`, {}, 6000);
    if (r.ok) {
      const d = await r.json();
      for (const s of d?.query?.search || []) out.push({ titulo: s.title, resumo: limparHtml(s.snippet || ""), link: `https://pt.wikipedia.org/wiki/${encodeURIComponent(String(s.title).replace(/ /g, "_"))}`, imagem: null });
    }
  } catch { /* segue */ }
  return out.slice(0, limite);
}

export async function buscarImagensGratis(query: string, limite = 6): Promise<{ titulo: string; link: string; imagem: string }[]> {
  try {
    const r = await fetchT(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(query)}&page_size=${limite}&mature=false`, { headers: { "User-Agent": "Fizu/1.0 (fizu.com.br)" } }, 8000);
    if (!r.ok) return [];
    const d = await r.json();
    return (d.results || []).map((i: any) => ({ titulo: i.title || query, link: i.foreign_landing_url || i.url, imagem: i.thumbnail || i.url })).filter((i: any) => i.link && i.imagem);
  } catch { return []; }
}
