// FIZU marketplace-import v8 — sem créditos: Jina Reader sem chave (grátis) + IA gratuita.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { gerarGratis } from '../_shared/motor_gratis.ts';

const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Max-Age': '86400' };
function corsResponse(body: string, status = 200) { return new Response(body, { status, headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' } }); }

function detectarPlataforma(url: string): string {
  if (url.includes('mercadolivre.com') || url.includes('mercadolibre.com')) return 'mercadolivre';
  if (url.includes('remax.com')) return 'remax';
  if (url.includes('olx.com.br')) return 'olx';
  if (url.includes('shopee.com.br')) return 'shopee';
  if (url.includes('amazon.com.br') || url.includes('amzn.to')) return 'amazon';
  if (url.includes('enjoei.com.br')) return 'enjoei';
  if (/zapimoveis|vivareal|imovelweb|quintoandar|chavesnamao|imovel/.test(url)) return 'imovel';
  return 'outro';
}
function extrairIdML(url: string): string | null { const m = url.match(/MLB-?(\d{8,12})/i); return m ? 'MLB' + m[1] : null; }

let _mlToken: { token: string; expira: number } | null = null;
async function getTokenML(): Promise<string | null> {
  const clientId = Deno.env.get('ML_CLIENT_ID'), clientSecret = Deno.env.get('ML_CLIENT_SECRET');
  if (!clientId || !clientSecret) return null;
  if (_mlToken && Date.now() < _mlToken.expira) return _mlToken.token;
  try {
    const resp = await fetch('https://api.mercadolibre.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret }) });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (!data.access_token) return null;
    _mlToken = { token: data.access_token, expira: Date.now() + ((data.expires_in || 21600) - 300) * 1000 };
    return _mlToken.token;
  } catch { return null; }
}
// deno-lint-ignore no-explicit-any
async function buscarItemML(itemId: string): Promise<any | null> {
  const token = await getTokenML();
  const headers: Record<string, string> = { 'Accept': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  try {
    const resp = await fetch(`https://api.mercadolibre.com/items/${itemId}`, { headers });
    if (!resp.ok) return null;
    const item = await resp.json();
    if (!item?.title) return null;
    let descricao = '';
    try { const d = await fetch(`https://api.mercadolibre.com/items/${itemId}/description`, { headers }); if (d.ok) descricao = ((await d.json())?.plain_text || '').substring(0, 1000); } catch { /* */ }
    return { titulo: item.title, preco: item.price || null, descricao, condicao: item.condition === 'new' ? 'novo' : 'usado',
      // deno-lint-ignore no-explicit-any
      imagens: (item.pictures || []).slice(0, 8).map((p: any) => p.secure_url || p.url),
      localizacao: [item.seller_address?.city?.name, (item.seller_address?.state?.id || '').replace('BR-', '')].filter(Boolean).join(', ') };
  } catch { return null; }
}
// deno-lint-ignore no-explicit-any
function extrairJsonLd(html: string): any {
  const tiposBons = ['Product','RealEstateListing','Residence','House','Apartment','SingleFamilyResidence','Offer','Accommodation','Place'];
  for (const match of html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const json = JSON.parse(match[1]);
      const nodes = Array.isArray(json) ? json : (Array.isArray(json['@graph']) ? json['@graph'] : [json]);
      for (const n of nodes) { const t = n && n['@type']; const tipo = Array.isArray(t) ? t[0] : t; if (tipo && tiposBons.includes(tipo)) return n; }
    } catch { /* */ }
  }
  return null;
}
function metaTag(html: string, attr: string, value: string): string {
  const re = new RegExp(`<meta[^>]+${attr}=["']${value}["'][^>]+content=["']([^"']+)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${value}["']`, 'i');
  return (html.match(re) || html.match(re2))?.[1]?.trim() || '';
}
const TITULOS_GENERICOS = /^(mercado\s?li[bv]re|olx|shopee|amazon|enjoei|re\/?max|remax)([\s|.-].*)?$/i;
// deno-lint-ignore no-explicit-any
function parseHtmlGenerico(html: string): any {
  const jsonLd = extrairJsonLd(html);
  // deno-lint-ignore no-explicit-any
  const result: any = {};
  result.titulo = jsonLd?.name || metaTag(html, 'property', 'og:title') || html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim() || '';
  result.descricao = (jsonLd?.description || metaTag(html, 'name', 'description') || metaTag(html, 'property', 'og:description') || '').substring(0, 1500);
  const precoJson = jsonLd?.offers?.price || jsonLd?.price;
  if (precoJson) result.preco = parseFloat(String(precoJson));
  if (!result.preco) { const m = html.match(/R\$\s*([\d.]+,\d{2}|\d[\d.]*)/); if (m) result.preco = parseFloat(m[1].replace(/\./g, '').replace(',', '.')) || null; }
  const imagens: string[] = [];
  // deno-lint-ignore no-explicit-any
  if (jsonLd?.image) (Array.isArray(jsonLd.image) ? jsonLd.image : [jsonLd.image]).forEach((i: any) => { const u = typeof i === 'string' ? i : i?.url; if (u) imagens.push(u); });
  if (!imagens.length) { const og = metaTag(html, 'property', 'og:image'); if (og) imagens.push(og); }
  result.imagens = imagens.slice(0, 8);
  result.condicao = String(jsonLd?.offers?.itemCondition || '').toLowerCase().includes('new') ? 'novo' : 'usado';
  return result;
}
// Jina Reader SEM chave (grátis, só com limite de ritmo) — com chave ele gasta créditos, então não usamos.
async function fetchRenderizado(url: string): Promise<string | null> {
  try {
    const r = await fetch(`https://r.jina.ai/${url}`, { headers: { 'Accept': 'text/plain', 'X-Return-Format': 'markdown', 'X-Timeout': '25' } });
    if (!r.ok) return null;
    const txt = await r.text();
    return (txt && txt.trim().length > 200) ? txt : null;
  } catch { return null; }
}
function extrairImagensMarkdown(md: string): string[] {
  const urls = new Set<string>();
  for (const m of md.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)) urls.add(m[1]);
  for (const m of md.matchAll(/(https?:\/\/[^\s)"'<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^\s)"'<>]*)?)/gi)) urls.add(m[1]);
  return [...urls].filter(u => !/(logo|icone?|sprite|favicon|placeholder|avatar|banner|pixel|\.svg)/i.test(u)).slice(0, 10);
}
// deno-lint-ignore no-explicit-any
async function extrairImovelIA(texto: string, url: string): Promise<any | null> {
  const prompt = `Você recebe o conteúdo renderizado de uma página de anúncio de IMÓVEL. Extraia os dados do imóvel ANUNCIADO (ignore menus, rodapés e outros imóveis listados).\n\nURL: ${url}\n\nCONTEÚDO:\n${texto.substring(0, 7000)}\n\nResponda APENAS com JSON válido, sem markdown:\n{"titulo":"título curto e descritivo do imóvel","preco": <número em reais sem símbolo, ou null>,"descricao":"descrição do imóvel em texto corrido","localizacao":"bairro, cidade","condicao":"usado","quartos": <número ou null>,"area": <número em m² ou null>}`;
  try {
    const raw = (await gerarGratis(undefined, prompt, 700, { json: true })).texto.replace(/```json/gi, '').replace(/```/g, '').trim();
    const j = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
    return j?.titulo ? j : null;
  } catch { return null; }
}
// deno-lint-ignore no-explicit-any
function montarDadosIA(ia: any, md: string, comExtras: boolean) {
  const extras: string[] = [];
  if (comExtras && ia.quartos) extras.push(`${ia.quartos} quarto(s)`);
  if (comExtras && ia.area) extras.push(`${ia.area} m²`);
  return { titulo: ia.titulo, preco: (ia.preco != null && !isNaN(Number(ia.preco))) ? Number(ia.preco) : null,
    descricao: ((extras.length ? extras.join(' · ') + '\n\n' : '') + (ia.descricao || '')).substring(0, 1500),
    condicao: ia.condicao || 'usado', localizacao: ia.localizacao || '', imagens: extrairImagensMarkdown(md) };
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: CORS_HEADERS });
  if (req.method !== 'POST') return corsResponse(JSON.stringify({ error: 'Method not allowed' }), 405);
  try {
    const { url } = await req.json();
    if (!url || typeof url !== 'string' || !url.startsWith('http')) return corsResponse(JSON.stringify({ ok: false, error: 'URL inválida' }), 400);
    const plataforma = detectarPlataforma(url);
    // deno-lint-ignore no-explicit-any
    let dados: any = null; let metodo = 'html';
    if (plataforma === 'mercadolivre') { const id = extrairIdML(url); if (id) { dados = await buscarItemML(id); if (dados) metodo = 'api-oficial'; } }
    if (!dados && (plataforma === 'remax' || plataforma === 'imovel')) {
      const md = await fetchRenderizado(url);
      if (md) { const ia = await extrairImovelIA(md, url); if (ia?.titulo) { dados = montarDadosIA(ia, md, true); metodo = 'render-ia'; } }
    }
    if (!dados) {
      const resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36', 'Accept': 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9' }, redirect: 'follow' });
      if (resp.ok) { const t = parseHtmlGenerico(await resp.text()); if (t?.titulo && !TITULOS_GENERICOS.test(t.titulo.trim())) dados = t; }
      if (!dados) {
        const md = await fetchRenderizado(url);
        if (md) { const ia = await extrairImovelIA(md, url); if (ia?.titulo) { dados = montarDadosIA(ia, md, false); metodo = 'render-ia'; } }
      }
    }
    if (!dados?.titulo || TITULOS_GENERICOS.test(dados.titulo.trim())) {
      const dica = plataforma === 'mercadolivre' ? 'Configure os secrets ML_CLIENT_ID e ML_CLIENT_SECRET para usar a API oficial.' : 'Não consegui ler este anúncio automaticamente. Preencha manualmente.';
      return corsResponse(JSON.stringify({ ok: false, error: dica, plataforma }), 422);
    }
    dados.titulo = dados.titulo.replace(/\s*[-|]\s*(Mercado Livre|OLX|Shopee|Amazon|RE\/?MAX).*/i, '').trim();
    return corsResponse(JSON.stringify({ ok: true, plataforma, metodo, dados: { titulo: dados.titulo, descricao: dados.descricao || '', preco: dados.preco || null, condicao: dados.condicao || 'usado', localizacao: dados.localizacao || '', imagens: dados.imagens || [], origem_url: url, origem_plataforma: plataforma } }));
  } catch (err) {
    return corsResponse(JSON.stringify({ ok: false, error: String(err) }), 500);
  }
});
