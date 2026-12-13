// comando-dev v9 — IA só gratuita (Gemini grátis lê o arquivo inteiro; Groq/Pollinations de reserva).
// Canal do fundador: a IA propõe um patch (old_str/new_str); aplicar exige PAT temporário.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL = Deno.env.get("SUPABASE_URL")!;
const SUPA_SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GITHUB_RO_PAT = Deno.env.get("GITHUB_RO_PAT");
const REPO = "Magggessi/fizu-site";
const BRANCH = "main";
const ARQUIVOS_PERMITIDOS = ["index.html", "feed.html", "login.html", "admin-seguranca.html"];
const sb = createClient(SUPA_URL, SUPA_SERVICE_KEY);

// deno-lint-ignore no-explicit-any
function decodeJwtPayload(jwt: string): any {
  const partes = jwt.split(".");
  if (partes.length < 2) throw new Error("JWT malformado");
  let p = partes[1].replace(/-/g, "+").replace(/_/g, "/");
  if (p.length % 4) p += "=".repeat(4 - (p.length % 4));
  return JSON.parse(atob(p));
}
function base64ParaTexto(b64: string): string {
  const bin = atob(b64.replace(/\n/g, "")); const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}
function textoParaBase64(txt: string): string {
  const bytes = new TextEncoder().encode(txt); let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}
async function verificarFundador(authHeader: string) {
  const r = await fetch(`${SUPA_URL}/functions/v1/admin-status`, { headers: { Authorization: authHeader } });
  const d = await r.json().catch(() => null);
  if (!d || !d.e_fundador || !d.mfa_ok || !d.sessao_recente) return { ok: false, detalhe: d };
  return { ok: true };
}
async function githubLerArquivo(caminho: string) {
  if (!GITHUB_RO_PAT) throw new Error("GITHUB_RO_PAT não configurado nos secrets da function");
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${caminho}?ref=${BRANCH}`, { headers: { Authorization: `Bearer ${GITHUB_RO_PAT}`, Accept: "application/vnd.github+json", "User-Agent": "fizu-comando-dev" } });
  if (!r.ok) throw new Error(`GitHub GET ${caminho}: ${r.status} ${await r.text()}`);
  const d = await r.json();
  return { conteudo: base64ParaTexto(d.content), sha: d.sha as string };
}
async function githubEscreverArquivo(caminho: string, conteudoNovo: string, sha: string, patEscrita: string, mensagem: string) {
  const r = await fetch(`https://api.github.com/repos/${REPO}/contents/${caminho}`, {
    method: "PUT", headers: { Authorization: `Bearer ${patEscrita}`, Accept: "application/vnd.github+json", "User-Agent": "fizu-comando-dev", "Content-Type": "application/json" },
    body: JSON.stringify({ message: mensagem, content: textoParaBase64(conteudoNovo), sha, branch: BRANCH }),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`GitHub PUT ${caminho}: ${r.status} ${JSON.stringify(d)}`);
  return d;
}
function detectarArquivo(comando: string): string | null {
  const lower = comando.toLowerCase();
  const e = ARQUIVOS_PERMITIDOS.filter((a) => lower.includes(a.toLowerCase()) || lower.includes(a.replace(".html", "")));
  return e.length === 1 ? e[0] : null;
}
// deno-lint-ignore no-explicit-any
function extrairJson(texto: string): any {
  const limpo = texto.replace(/```json/gi, "").replace(/```/g, "").trim();
  try { return JSON.parse(limpo); } catch { /* */ }
  const i = limpo.indexOf("{"), f = limpo.lastIndexOf("}");
  if (i !== -1 && f > i) { try { return JSON.parse(limpo.slice(i, f + 1)); } catch { /* */ } }
  return null;
}

async function propor(comando: string, userId: string) {
  const arquivo = detectarArquivo(comando);
  if (!arquivo) return { ok: false, erro: `Cita qual arquivo (${ARQUIVOS_PERMITIDOS.join(", ")}) no comando — não dá pra adivinhar com segurança.` };
  const { conteudo, sha } = await githubLerArquivo(arquivo);
  const system = `Você é um engenheiro sênior trabalhando no código do Fizu (fizu.com.br). Vai receber o conteúdo atual de um arquivo e um comando em português descrevendo uma mudança. Proponha um patch CIRÚRGICO: ache o trecho exato do arquivo que precisa mudar e escreva o texto que deve substituí-lo. Regras: "old_str" deve ser uma cópia EXATA e ÚNICA de um trecho do arquivo (não resuma, não mude espaços/quebras de linha) — inclua o contexto mínimo necessário pra ser inequívoco. Nunca mude nada que o comando não pediu. Responda APENAS com JSON válido: {"resumo":"...","old_str":"...","new_str":"..."}`;
  let raw = "";
  try { raw = (await gerarGratis(system, `ARQUIVO: ${arquivo}\n\nCONTEÚDO ATUAL:\n${conteudo}\n\nCOMANDO DO FUNDADOR: ${comando}`, 8000, { json: true })).texto; }
  catch (e) { return { ok: false, erro: `Falha ao chamar a IA gratuita: ${String(e).slice(0, 200)}` }; }
  const parsed = extrairJson(raw);
  if (!parsed) return { ok: false, erro: "A IA não retornou um JSON válido. Tenta reformular o comando." };
  const { resumo, old_str, new_str } = parsed;
  if (!old_str || typeof old_str !== "string") return { ok: false, erro: "A proposta não veio com um trecho pra localizar no arquivo." };
  const ocorrencias = conteudo.split(old_str).length - 1;
  if (ocorrencias !== 1) return { ok: false, erro: `O trecho identificado aparece ${ocorrencias} vez(es) no arquivo (precisa ser exatamente 1). Tenta um comando mais específico.` };
  const conteudoNovo = conteudo.replace(old_str, new_str || "");
  const { data: proposta, error } = await sb.from("comando_dev_propostas").insert({ comando, arquivo, conteudo_anterior_sha: sha, conteudo_novo: conteudoNovo, resumo: resumo || null, criado_por: userId }).select().single();
  if (error) throw error;
  return { ok: true, proposta_id: proposta.id, arquivo, resumo: resumo || null, preview_antes: old_str, preview_depois: new_str };
}

async function aplicar(propostaId: string, patEscrita: string) {
  if (!patEscrita) return { ok: false, erro: "Falta o PAT de escrita temporário pra aplicar." };
  const { data: proposta, error } = await sb.from("comando_dev_propostas").select("*").eq("id", propostaId).single();
  if (error || !proposta) return { ok: false, erro: "Proposta não encontrada." };
  if (proposta.status !== "pendente") return { ok: false, erro: `Essa proposta já está '${proposta.status}'.` };
  try {
    const resultado = await githubEscreverArquivo(proposta.arquivo, proposta.conteudo_novo, proposta.conteudo_anterior_sha, patEscrita, `comando-dev: ${(proposta.resumo || proposta.comando || "").toString().slice(0, 180)}`);
    await sb.from("comando_dev_propostas").update({ status: "aplicada", aplicado_em: new Date().toISOString(), commit_sha: resultado?.commit?.sha || null }).eq("id", propostaId);
    return { ok: true, commit_sha: resultado?.commit?.sha || null };
  } catch (e) {
    return { ok: false, erro: `Falha ao aplicar: ${String(e)}. O arquivo pode ter mudado desde a proposta — gera uma nova.` };
  }
}

async function descartar(propostaId: string) {
  const { error } = await sb.from("comando_dev_propostas").update({ status: "descartada" }).eq("id", propostaId).eq("status", "pendente");
  return error ? { ok: false, erro: String(error) } : { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const h = { ...CORS, "content-type": "application/json" };
  try {
    const authHeader = req.headers.get("authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return new Response(JSON.stringify({ ok: false, erro: "sem_token" }), { status: 401, headers: h });
    const v = await verificarFundador(authHeader);
    if (!v.ok) return new Response(JSON.stringify({ ok: false, erro: "acesso_negado", detalhe: v.detalhe }), { status: 403, headers: h });
    const userId = decodeJwtPayload(jwt).sub as string;
    const body = await req.json().catch(() => ({}));
    let resultado;
    if (body.modo === "propor") resultado = await propor(String(body.comando || ""), userId);
    else if (body.modo === "aplicar") resultado = await aplicar(String(body.proposta_id || ""), String(body.pat_escrita || ""));
    else if (body.modo === "descartar") resultado = await descartar(String(body.proposta_id || ""));
    else resultado = { ok: false, erro: "modo inválido — use 'propor', 'aplicar' ou 'descartar'" };
    return new Response(JSON.stringify(resultado), { headers: h });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, erro: String(err) }), { status: 500, headers: h });
  }
});
