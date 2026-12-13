// agentes-chat v17 — IA só gratuita (Gemini grátis → Groq grátis → Pollinations).
import { gerarGratis } from "../_shared/motor_gratis.ts";

Deno.serve(async (req) => {
  const headers = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info' };
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  try {
    const { personalidade, messages } = await req.json();
    const msgs = (Array.isArray(messages) ? messages : [])
      // deno-lint-ignore no-explicit-any
      .map((m: any) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: typeof m.content === 'string' ? m.content : (Array.isArray(m.content) ? m.content.map((c: any) => c.text || '').join(' ') : '') }))
      .filter((m: { content: string }) => m.content);
    const { texto } = await gerarGratis(personalidade || undefined, msgs.length ? msgs : 'Olá', 300);
    return new Response(JSON.stringify({ text: texto }), { headers });
  } catch (err) {
    return new Response(JSON.stringify({ error: String((err as Error).message || err), text: '' }), { status: 500, headers });
  }
});
