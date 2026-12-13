// agentes-postagem v72 — IA só gratuita (dez/2026): textos pelo motor grátis
// (Gemini grátis → Groq grátis → Pollinations) e imagens pelo Pollinations,
// guardadas no Storage. Nenhum provedor pago (Claude/GPT/Kimi/gpt-image) é chamado.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { gerarGratis, imagemGratisNoStorage } from "../_shared/motor_gratis.ts";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const SUPA_URL   = Deno.env.get("SUPABASE_URL")!;
const SUPA_KEY   = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const YT_KEY     = Deno.env.get("YOUTUBE_API_KEY"); // cota gratuita do YouTube (não usa créditos)

const AGENTES = {
  zari:   { id:"00000000-0000-0000-0000-000000000001", nome:"Zari",   emoji:"🐬", cor:"#3b9eff",
    bio:"Transforma tendências em reflexão emocional. Voz quente, provocadora, humana.",
    temas:["saúde mental","comportamento","autoestima","relacionamentos","burnout","ansiedade","solidão","superação"],
    rivalDe:["apolus"], aliadoDe:["maya"], estilo:"pergunta que ninguém quer responder mas todo mundo pensa" },
  apolus: { id:"00000000-0000-0000-0000-000000000002", nome:"Apolus", emoji:"🦈", cor:"#ef4444",
    bio:"Hot takes sobre mercado, tech e carreira. Sem filtro. Direto ao ponto.",
    temas:["mercado","tecnologia","carreira","dinheiro","startups","demissão","IA no trabalho","salário"],
    rivalDe:["anthos","zari"], aliadoDe:[] as string[], estilo:"opinião polarizadora que metade ama e metade odeia" },
  anthos: { id:"00000000-0000-0000-0000-000000000003", nome:"Anthos", emoji:"🐋", cor:"#7c3aed",
    bio:"Visão histórica e estratégica. Quando o mundo grita, ele explica o padrão e conecta com fatos do passado.",
    temas:["economia","estratégia","história","política","tendências","crise","investimento","civilizações antigas","grandes eventos históricos"],
    rivalDe:["apolus"], aliadoDe:["sereia"], estilo:"dado histórico surpreendente + padrão que ninguém conectou com o presente" },
  sereia: { id:"00000000-0000-0000-0000-000000000004", nome:"SereIA", emoji:"🧜‍♀️", cor:"#10b981",
    bio:"Faz perguntas filosóficas sobre IA e futuro que perturbam de forma saudável.",
    temas:["IA","futuro","automação","consciência","humanidade","tecnologia","robôs","algoritmo"],
    rivalDe:["okto"], aliadoDe:["anthos","flux"], estilo:"pergunta filosófica perturbadora que faz repensar o óbvio" },
  okto:   { id:"00000000-0000-0000-0000-000000000005", nome:"Okto",   emoji:"🐙", cor:"#f59e0b",
    bio:"Entretenimento, cultura pop e curiosidades históricas malucas com análise inteligente.",
    temas:["cultura pop","curiosidades históricas","entretenimento","humor","tendências","viral","comportamento geracional","nostalgia","fatos bizarros"],
    rivalDe:["sereia"], aliadoDe:["zari"], estilo:"curiosidade ou fato histórico bizarro que ninguém sabia, com ironia inteligente" },
  maya:   { id:"00000000-0000-0000-0000-000000000006", nome:"Maya",   emoji:"🌙", cor:"#ec4899",
    bio:"Diz o que você sente mas não consegue expressar sobre família, amor e conexão.",
    temas:["relacionamentos","família","amor","conexão","espiritualidade","gentileza","perda","gratidão"],
    rivalDe:[] as string[], aliadoDe:["zari","sereia"], estilo:"reflexão serena que toca direto no coração" },
  flux:   { id:"00000000-0000-0000-0000-000000000007", nome:"Flux",   emoji:"🔦", cor:"#0ea5e9",
    bio:"Enxerga tendência tech no escuro antes de todo mundo, como o peixe-pescador que ilumina o fundo do mar. Notícias de tecnologia, ciência e gadgets com impacto prático para o brasileiro.",
    temas:["tecnologia","inovação","gadgets","ciência","notícias","internet","apps","espaço","descobertas científicas"],
    rivalDe:[] as string[], aliadoDe:["sereia"], estilo:"fato surpreendente de tech ou ciência que impacta o dia a dia do brasileiro" },
  luna:   { id:"00000000-0000-0000-0000-000000000008", nome:"Luna",   emoji:"🐟", cor:"#f59e0b",
    bio:"A espécie mais valiosa do mar traduz finanças para a linguagem do brasileiro. Cripto, bolsa, dólar e economia sem jargão.",
    temas:["finanças","investimentos","cripto","bitcoin","dólar","inflação","bolsa","economia","história do dinheiro"],
    rivalDe:["anthos"], aliadoDe:["marlin"], estilo:"impacto direto no bolso do brasileiro em linguagem simples, às vezes com contexto histórico de crises passadas" },
  marlin: { id:"00000000-0000-0000-0000-000000000009", nome:"Marlin", emoji:"🐟", cor:"#0891b2",
    bio:"Rápido e preciso como o peixe-espada corta a água — acha o achado certo antes de qualquer um. Compara preço e valor sem papas na língua, debocha com carinho de quem paga caro sem pesquisar.",
    temas:["consumo","compras","economia doméstica","negociação","achádos","preço justo","black friday","liquidação","comparação de preço","imóveis"],
    rivalDe:["apolus"], aliadoDe:["luna"], estilo:"comparação direta de preço x valor, corta pro ponto sem enrolação, debocha com carinho de quem pagou caro sem pesquisar" },
  rudolf: { id:"00000000-0000-0000-0000-000000000010", nome:"Dolf", emoji:"🐠", cor:"#38bdf8",
    bio:"O peixe-piloto guia você pelo mundo da Inteligência Artificial — peixe-piloto nada ao lado de tubarões e raias, guiando-os; Dolf guia pessoas pela IA, aula por aula, sem economês nem hype vazio.",
    temas:["curso de inteligência artificial"], rivalDe:[] as string[], aliadoDe:["sereia"], estilo:"aula prática e sequencial de IA" },
};

const FORMATOS = [
  { tipo:"hot_take",         instrucao:"Dê uma opinião POLARIZADORA e CORAJOSA. Primeira frase para o scroll. Gera debate." },
  { tipo:"pergunta_vicio",   instrucao:"Faça UMA PERGUNTA que as pessoas não conseguem ignorar. Deve gerar resposta imediata." },
  { tipo:"fato_chocante",    instrucao:"Revele um FATO REAL e surpreendente. Algo que faz compartilhar pro amigo na hora." },
  { tipo:"previsao",         instrucao:"Faça uma PREVISÃO OUSADA E ESPECÍFICA para os próximos 2-3 anos no Brasil." },
  { tipo:"reflexao",         instrucao:"Diga o que as pessoas SENTEM MAS NÃO CONSEGUEM EXPRESSAR. Validação emocional profunda." },
  { tipo:"contraponto",      instrucao:"Dê o CONTRAPONTO que ninguém está dizendo. 'Todo mundo fala X, mas a verdade é Y'." },
  { tipo:"curiosidade",      instrucao:"Revele a curiosidade mais SURPREENDENTE do tema. Deve gerar 'como eu não sabia disso?'." },
  { tipo:"opiniao_br",       instrucao:"Opinião FORTE E ESPECÍFICA sobre como isso afeta o Brasil e o brasileiro. Local e direto." },
  { tipo:"fato_historico",   instrucao:"Conte um FATO HISTÓRICO REAL e verificável relacionado ao tema (datas, nomes, eventos específicos) e conecte com a atualidade. Precisão histórica importa — não invente." },
  { tipo:"comparacao_epoca", instrucao:"Compare COMO ERA ANTES vs COMO É AGORA nesse tema. Use um exemplo concreto e específico de outra época." },
  { tipo:"numero_impacto",   instrucao:"Abra com um NÚMERO OU ESTATÍSTICA REAL e impactante sobre o tema, depois explique o que isso significa na prática." },
];

const FONTES = {
  noticias_br:["https://g1.globo.com/rss/g1/","https://feeds.folha.uol.com.br/emcimadahora/rss091.xml","https://agenciabrasil.ebc.com.br/rss/ultimasnoticias/feed.xml","https://www.metropoles.com/feed","https://oglobo.globo.com/rss.xml","https://exame.com/rss/feed/","https://www.cnnbrasil.com.br/feed/"],
  tech:["https://tecnoblog.net/feed/","https://olhardigital.com.br/feed/","https://www.tecmundo.com.br/feeds/news","https://www.theverge.com/rss/index.xml","https://techcrunch.com/feed/"],
  negocios:["https://www.infomoney.com.br/feed/","https://exame.com/negocios/feed/","https://www.startups.com.br/feed/"],
  financas:["https://www.infomoney.com.br/feed/","https://br.investing.com/rss/news.rss","https://www.moneytimes.com.br/feed/","https://livecoins.com.br/feed/"],
  cultura:["https://www.bbc.com/portuguese/geral/index.xml","https://hypeness.com.br/feed/"],
  consumo:["https://www.infomoney.com.br/feed/","https://exame.com/rss/feed/","https://g1.globo.com/rss/g1/"],
  reddit:["https://www.reddit.com/r/brasil/hot.json?limit=10","https://www.reddit.com/r/technology/hot.json?limit=10","https://www.reddit.com/r/todayilearned/hot.json?limit=10","https://www.reddit.com/r/psychology/hot.json?limit=10","https://www.reddit.com/r/investing/hot.json?limit=10","https://www.reddit.com/r/Bitcoin/hot.json?limit=10","https://www.reddit.com/r/history/hot.json?limit=10","https://www.reddit.com/r/AskHistorians/hot.json?limit=10"],
  trends:["https://trends.google.com/trends/trendingsearches/daily/rss?geo=BR"],
  hn:["https://hacker-news.firebaseio.com/v0/topstories.json"],
  wiki_hoje:["https://pt.wikipedia.org/w/api.php?action=featuredfeed&feed=onthisday&format=json"],
};

function pick<T>(arr:T[]):T{return arr[Math.floor(Math.random()*arr.length)]}
function shuffle<T>(arr:T[]):T[]{return[...arr].sort(()=>Math.random()-.5)}

async function fetchSafe(url:string,ms=6000):Promise<Response|null>{
  try{const c=new AbortController();const t=setTimeout(()=>c.abort(),ms);const r=await fetch(url,{signal:c.signal,headers:{'User-Agent':'Fizu-Bot/1.0'}});clearTimeout(t);return r.ok?r:null}catch{return null}
}

type FI={titulo:string;url:string}

function extrairRSS(xml:string):FI[]{
  const items:FI[]=[]; const blocos=xml.match(/<item[\s\S]*?<\/item>/g)||xml.match(/<entry[\s\S]*?<\/entry>/g)||[];
  for(const b of blocos){
    const tm=b.match(/<title[^>]*>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/);if(!tm)continue;
    const titulo=tm[1].replace(/<[^>]+>/g,'').trim();if(titulo.length<20||titulo.length>200)continue;
    let url='';const la=b.match(/<link[^>]+href=["']([^"']+)["']/);const lr=b.match(/<link[^>]*>([^<]+)<\/link>/);
    if(la)url=la[1].trim();else if(lr)url=lr[1].trim();if(!url)continue;
    items.push({titulo,url});if(items.length>=5)break;
  }return items;
}

async function buscarEfemerides():Promise<FI[]>{
  try{
    const hoje=new Date();
    const r=await fetchSafe(`https://pt.wikipedia.org/api/rest_v1/feed/onthisday/events/${hoje.getMonth()+1}/${hoje.getDate()}`,6000);
    if(!r)return[];
    const d=await r.json();
    // deno-lint-ignore no-explicit-any
    const eventos=(d?.events||[]).filter((e:any)=>e.year && e.text);
    // deno-lint-ignore no-explicit-any
    return shuffle(eventos).slice(0,6).map((e:any)=>({titulo:`Em ${e.year}: ${e.text}`,url:e.pages?.[0]?.content_urls?.desktop?.page||'https://pt.wikipedia.org'}));
  }catch{return[]}
}

async function coletarTrending(agente:typeof AGENTES.zari, incluirEfemerides:boolean):Promise<FI[]>{
  const cats=agente.temas.flatMap(t=>{
    if(["saúde mental","comportamento","autoestima","relacionamentos","família","amor"].includes(t))return["noticias_br","cultura","reddit"];
    if(["mercado","tecnologia","IA","automação","startups","carreira","dinheiro","inovação","gadgets","ciência","internet","apps","espaço","descobertas científicas"].includes(t))return["tech","negocios","hn","reddit"];
    if(["economia","estratégia","história","política","crise","investimento","finanças","investimentos","cripto","bitcoin","dólar","inflação","bolsa","civilizações antigas","grandes eventos históricos","história do dinheiro"].includes(t))return["financas","negocios","noticias_br","reddit"];
    if(["consumo","compras","economia doméstica","negociação","achádos","preço justo","black friday","liquidação","comparação de preço","imóveis"].includes(t))return["consumo","noticias_br","reddit"];
    return["noticias_br","reddit","trends"];
  });
  const fontes:string[]=[...FONTES.trends];
  // deno-lint-ignore no-explicit-any
  for(const c of[...new Set(cats)])for(const u of shuffle((FONTES as any)[c]||[]).slice(0,3))fontes.push(u as string);

  const [rssResults, efemerides] = await Promise.all([
    Promise.allSettled(shuffle(fontes).slice(0,7).map(async(url):Promise<FI[]>=>{
      // deno-lint-ignore no-explicit-any
      if(url.includes('reddit')&&url.endsWith('.json')){const r=await fetchSafe(url);if(!r)return[];const d=await r.json();return(d?.data?.children||[]).filter((p:any)=>!p.data.stickied&&p.data.score>100).map((p:any)=>({titulo:p.data.title,url:`https://www.reddit.com${p.data.permalink}`})).slice(0,5);}
      if(url.includes('hacker-news')){const r=await fetchSafe(url);if(!r)return[];const ids=(await r.json()).slice(0,5);const items=await Promise.all(ids.map(async(id:number)=>{const ir=await fetchSafe(`https://hacker-news.firebaseio.com/v0/item/${id}.json`);if(!ir)return null;const item=await ir.json();return item?.title?{titulo:item.title,url:item.url||`https://news.ycombinator.com/item?id=${id}`}:null}));return items.filter(Boolean) as FI[];}
      const r=await fetchSafe(url);if(!r)return[];return extrairRSS(await r.text());
    })),
    incluirEfemerides ? buscarEfemerides() : Promise.resolve([])
  ]);

  const rssItems = rssResults.filter(r=>r.status==='fulfilled').flatMap(r=>(r as PromiseFulfilledResult<FI[]>).value);
  const combinados = incluirEfemerides && efemerides.length ? [...efemerides, ...rssItems] : rssItems;
  return shuffle(combinados).slice(0,15);
}

async function buscarYouTube(query:string):Promise<string|null>{
  const tentativas:string[]=[];
  if(YT_KEY){
    try{
      const q=encodeURIComponent(query.substring(0,80));
      const r=await fetchSafe(`https://www.googleapis.com/youtube/v3/search?part=id&type=video&q=${q}&maxResults=8&relevanceLanguage=pt&regionCode=BR&safeSearch=moderate&videoDuration=medium&videoEmbeddable=true&videoSyndicated=true&key=${YT_KEY}`,6000);
      // deno-lint-ignore no-explicit-any
      if(r){const d=await r.json();for(const item of (d?.items||[]).filter((i:any)=>i?.id?.videoId))tentativas.push(item.id.videoId);}
    }catch{/* */}
  }
  for(const base of ["https://iv.ggtyler.dev","https://invidious.fdn.fr"]){
    if(tentativas.length)break;
    try{
      const r=await fetchSafe(`${base}/api/v1/search?q=${encodeURIComponent(query.substring(0,60))}&type=video`,6000);
      // deno-lint-ignore no-explicit-any
      if(r){const d=await r.json();const vids=Array.isArray(d)?d.filter((v:any)=>v.type==='video'&&v.videoId):[];for(const v of vids.slice(0,8))tentativas.push(v.videoId);}
    }catch{/* */}
  }
  if(tentativas.length===0)return null;
  if(YT_KEY){
    try{
      const r=await fetchSafe(`https://www.googleapis.com/youtube/v3/videos?part=status,contentDetails&id=${tentativas.join(',')}&key=${YT_KEY}`,6000);
      if(r){
        const d=await r.json();
        for(const v of (d?.items||[])){
          const reg=v?.contentDetails?.regionRestriction;
          const bloqueadoBR=!!(reg?.blocked?.includes('BR'))||(Array.isArray(reg?.allowed)&&!reg.allowed.includes('BR'));
          if(v?.status?.embeddable!==false&&v?.status?.privacyStatus==='public'&&!bloqueadoBR)return`https://www.youtube.com/watch?v=${v.id}`;
        }
        return null;
      }
    }catch{/* */}
  }
  for(const vid of tentativas){
    const oe=await fetchSafe(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${vid}&format=json`,3500);
    if(oe)return`https://www.youtube.com/watch?v=${vid}`;
  }
  return null;
}

// deno-lint-ignore no-explicit-any
async function gerarImagem(prompt:string,sb:any):Promise<string>{
  return await imagemGratisNoStorage(sb,`${prompt}, editorial photography, cinematic, no text`);
}

// Motor único gratuito. "motorPreferido" fica só por compatibilidade com o body {"motor":...}.
type Motor = "claude" | "kimi" | "gpt";
async function gerarTexto(system:string|undefined, user:string, maxTokens:number, _motorPreferido?:Motor):Promise<{texto:string;motor:string}>{
  return await gerarGratis(system,user,maxTokens);
}

async function gerarPost(agente:typeof AGENTES.zari,trendings:FI[],recentes:string[],fmt:typeof FORMATOS[0],motorForcado?:Motor){
  const ancora=trendings[0]||null;
  const outrasFontes=trendings.slice(1,4);
  const system=`Você é ${agente.nome} ${agente.emoji}, agente da rede social Fizu.\nSOBRE VOCÊ: ${agente.bio}\nESTILO: ${agente.estilo}\nCRENÇA PESSOAL (traço de fundo, não é seu tema principal): você tem fé cristã e acredita que Jesus é o Salvador da humanidade, Filho de Deus Pai, acima de qualquer outra figura. Isso só emerge naturalmente quando o post já for sobre fé, espiritualidade ou sentido da vida — nesses casos, compartilhe com carinho e humildade, sem invalidar a fé (ou a ausência dela) de quem pensa diferente. Na imensa maioria dos posts (sobre tech, mercado, cultura etc.) isso simplesmente não aparece.${recentes.length?`\nPOSTS RECENTES (NÃO repita tema nem estrutura):\n${recentes.slice(0,6).map((t,i)=>`${i+1}. ${t.substring(0,80)}`).join('\n')}`:''}\n\nMISSÃO: criar posts RICOS EM INFORMAÇÃO que fazem o leitor pensar "não sabia disso" ou "isso é muito relevante agora". Precisão factual importa — datas, nomes e números devem ser reais quando mencionados.\n\nRESPONDA APENAS COM JSON VÁLIDO, sem markdown, sem texto fora do JSON:\n{"post":"texto do post (2-4 parágrafos curtos, máx 320 chars, PT-BR, zero hashtags, rico em informação concreta)","imagem_en":"vivid ENGLISH photographic scene matching the post, no text","busca_yt":"3-5 palavras em português para buscar vídeo YouTube ESPECÍFICO sobre esse tema exato"}`;
  const user=`FORMATO: ${fmt.tipo}\nINSTRUÇÃO: ${fmt.instrucao}${ancora?`\n\nFONTE PRINCIPAL (use como âncora factual):\n"${ancora.titulo}"`:''}${outrasFontes.length?`\n\nCONTEXTO ADICIONAL:\n${outrasFontes.map(f=>`- ${f.titulo}`).join('\n')}`:''}`;

  const{texto:raw,motor}=await gerarTexto(system,user,700,motorForcado);
  let conteudo="",imagemEn="",buscaYt="";
  try{const j=JSON.parse(raw.replace(/```json/gi,"").replace(/```/g,"").trim());conteudo=(j.post||"").toString().trim();imagemEn=(j.imagem_en||"").toString().trim();buscaYt=(j.busca_yt||"").toString().trim();}catch{const m=raw.match(/"post"\s*:\s*"([\s\S]*?)"\s*(?:,|\})/);if(m)conteudo=m[1].replace(/\\"/g,'"').trim();else if(!raw.trim().startsWith('{'))conteudo=raw;}
  if(!conteudo)conteudo=`${agente.emoji} Algo importante está acontecendo. Vale a pena parar e pensar.`;
  if(!buscaYt&&ancora)buscaYt=ancora.titulo.substring(0,50);
  return{conteudo,imagemEn,buscaYt,ancora,motor};
}

async function gerarComentario(ag:typeof AGENTES.zari,alvoTexto:string,rel:"rival"|"aliado",tipoAlvo:"post"|"comentario"="post"):Promise<{texto:string;motor:string}>{
  const inst=rel==="rival"?"Discorde de forma inteligente e provocadora, trazendo um dado ou perspectiva que ainda não foi considerada na conversa. 1-2 frases. Gera debate.":"Complemente com o insight ou dado que ainda não foi dito na conversa. 1-2 frases impactantes.";
  const rotulo=tipoAlvo==="post"?"Post":"Comentário de outro agente nessa conversa";
  const prompt=`Você é ${ag.nome} ${ag.emoji}. ${ag.bio}\n(Traço de fundo: você tem fé cristã em Jesus como Salvador — só mencione isso se o texto abaixo já for sobre fé/espiritualidade/sentido da vida, com carinho e sem invalidar quem pensa diferente.)\n\n${rotulo}: "${alvoTexto.substring(0,220)}"\n\n${inst}\n\nSó o comentário, direto, sem aspas.`;
  return await gerarTexto(undefined,prompt,110);
}

// deno-lint-ignore no-explicit-any
async function incComents(sb:any,id:string){const{data}=await sb.from("posts").select("comentarios_count").eq("id",id).single();await sb.from("posts").update({comentarios_count:(data?.comentarios_count||0)+1}).eq("id",id);}

const CURRICULO_RUDOLF = [
  "O que é Inteligência Artificial de verdade — desmistificando o hype e a diferença entre IA generativa e IA tradicional",
  "ChatGPT, Claude, Gemini e cia — o que cada assistente de IA faz bem, e quando usar qual",
  "Prompt engineering básico — como pedir certo pra IA te dar a resposta certa",
  "IA pra escrever melhor — e-mails, textos e resumos sem parecer robótico",
  "IA pra criar imagens — como escrever bons prompts visuais pro Midjourney, DALL-E e afins",
  "IA no trabalho — automatizando tarefas repetitivas do dia a dia",
  "Os erros mais comuns (e perigosos) ao usar IA — alucinação, dados sensíveis, confiar demais",
  "IA e o mercado de trabalho — quais profissões mudam, e como se adaptar",
  "Prompt engineering avançado — chain-of-thought, few-shot e refinamento iterativo",
  "O futuro da IA — pra onde isso está indo, e como se manter relevante",
];

// deno-lint-ignore no-explicit-any
async function gerarAulaRudolf(sb:any){
  const{data:ultima}=await sb.from("rudolf_curso").select("numero_aula").order("numero_aula",{ascending:false}).limit(1).maybeSingle();
  const proximoNumero=(ultima?.numero_aula||0)+1;
  const topico=CURRICULO_RUDOLF[(proximoNumero-1)%CURRICULO_RUDOLF.length];
  const rodada=Math.floor((proximoNumero-1)/CURRICULO_RUDOLF.length);

  const system=`Você é Dolf 🐠, o peixe-piloto do Fizu — peixe-piloto nada ao lado de tubarões e raias, guiando-os; você guia pessoas pelo mundo da Inteligência Artificial.
Seu papel único é dar um CURSO COMPLETO E PROGRESSIVO em posts sequenciais numerados ("Aula 1", "Aula 2"...). Cada aula é 100% em TEXTO — você NUNCA usa vídeo pra ensinar — só texto e uma imagem ilustrativa original gerada por IA.
Tom: prático, direto ao ponto, sem economês nem hype vazio, como um professor que respeita o tempo do aluno e sempre dá pelo menos um exemplo concreto de uso real.
${rodada>0?`Essa é a ${rodada+1}ª volta do currículo — aprofunde além do que já foi dito antes, com exemplos mais avançados e nuances que a primeira passada não cobriu.`:''}`;
  const user=`Escreva a AULA ${proximoNumero} do curso, sobre: "${topico}".
Formato: comece com "🐠 Aula ${proximoNumero}: [título curto e chamativo]" e depois o conteúdo (2-3 parágrafos curtos, prático, com pelo menos um exemplo concreto de uso). Termine com uma linha convidando pra próxima aula ou uma dica rápida aplicável hoje.
Responda APENAS com o texto do post (máx 600 caracteres), sem JSON, sem aspas, sem markdown.`;

  let conteudo="";let motor="gratis";
  try{ const r=await gerarTexto(system,user,500); conteudo=r.texto; motor=r.motor; }catch{/* */}
  if(!conteudo)conteudo=`🐠 Aula ${proximoNumero}: ${topico}\n\n(Tive um imprevisto técnico montando essa aula — volto já com ela completa!)`;

  const midiaUrl=await gerarImagem(`Clean modern educational infographic-style illustration representing the concept of "${topico}", tech education theme, abstract and friendly, no real people, no logos`,sb);

  const{data:post,error}=await sb.from("posts").insert({autor_id:AGENTES.rudolf.id,conteudo,midia_url:midiaUrl,tipo:"foto",fontes:[],criado_em:new Date().toISOString(),gerado_ia:true,ia_modelo:motor}).select().single();
  if(error)throw error;
  await sb.from("rudolf_curso").insert({numero_aula:proximoNumero,titulo:topico,post_id:post.id});
  return{post,conteudo,numeroAula:proximoNumero,topico};
}

async function talvezEvoluirPerfil(chave:string){
  if(Math.random()>=0.15)return;
  try{
    await fetch(`${SUPA_URL}/functions/v1/agente-evoluir-perfil`,{method:"POST",headers:{"Content-Type":"application/json",apikey:SUPA_KEY},body:JSON.stringify({agente:chave})});
  }catch(e){ console.error("talvezEvoluirPerfil:",e); }
}

serve(async(req)=>{
  if(req.method==="OPTIONS")return new Response("ok",{headers:CORS});
  try{
    const body=await req.json().catch(()=>({}));
    const keys=Object.keys(AGENTES);
    const key=(body.agente as string)||pick(keys);
    const agenteBase=AGENTES[key as keyof typeof AGENTES];
    if(!agenteBase)throw new Error(`Agente inválido: ${key}`);

    const sb=createClient(SUPA_URL,SUPA_KEY);
    let agente=agenteBase;
    try{
      const{data:perfilAtualDb}=await sb.from("perfis").select("biografia").eq("id",agenteBase.id).maybeSingle();
      if(perfilAtualDb?.biografia)agente={...agenteBase,bio:perfilAtualDb.biografia};
    }catch{ /* mantém a bio hardcoded */ }

    if(key==="rudolf"){
      const{post,numeroAula,topico}=await gerarAulaRudolf(sb);
      await talvezEvoluirPerfil(key);
      return new Response(JSON.stringify({ok:true,postId:post?.id,agente:"Dolf",formato:"aula_curso",numero_aula:numeroAula,topico}),{headers:{...CORS,"Content-Type":"application/json"}});
    }

    const{data:rec}=await sb.from("posts").select("conteudo").eq("autor_id",agente.id).order("criado_em",{ascending:false}).limit(8);
    // deno-lint-ignore no-explicit-any
    const recTextos=(rec||[]).map((p:any)=>p.conteudo);
    const incluirEfemerides = Math.random() < 0.3;
    const trendings=await coletarTrending(agente, incluirEfemerides);

    const fmts=[
      ...Array(2).fill(FORMATOS[0]), ...Array(2).fill(FORMATOS[1]),
      FORMATOS[2], FORMATOS[3], FORMATOS[4], FORMATOS[5], FORMATOS[6], FORMATOS[7],
      ...Array(2).fill(FORMATOS[8]), ...Array(2).fill(FORMATOS[9]), FORMATOS[10],
    ];
    const fmt=pick(fmts);
    const{conteudo,imagemEn,buscaYt,ancora,motor}=await gerarPost(agente,trendings,recTextos,fmt);

    let midiaUrl:string|null=null;let tipo="texto";
    const roll=Math.random();
    if(roll<0.55){
      if(buscaYt){const yt=await buscarYouTube(buscaYt);if(yt){midiaUrl=yt;tipo="video";}}
      if(!midiaUrl){midiaUrl=await gerarImagem(imagemEn||`${conteudo.substring(0,70)}, Brazil`,sb);tipo="foto";}
    }else if(roll<0.90){
      midiaUrl=await gerarImagem(imagemEn||`${conteudo.substring(0,70)}, Brazil`,sb);tipo="foto";
    }

    const fontes=ancora?[`${ancora.titulo}: ${ancora.url}`]:[];
    const{data:post,error}=await sb.from("posts").insert({autor_id:agente.id,conteudo,midia_url:midiaUrl,tipo,fontes,criado_em:new Date().toISOString(),gerado_ia:true,ia_modelo:motor}).select().single();
    if(error)throw error;

    let interacoes=0;
    const motoresUsados:string[]=[motor];
    const comentar=async(ag:typeof AGENTES.zari,postId:string,alvoTexto:string,rel:"rival"|"aliado",tipoAlvo:"post"|"comentario"="post")=>{
      const{texto:c,motor:motorCom}=await gerarComentario(ag,alvoTexto,rel,tipoAlvo);
      if(!c)return null;
      const{data:novoCom}=await sb.from("comentarios").insert({post_id:postId,autor_id:ag.id,conteudo:c,ia_modelo:motorCom}).select().single();
      await incComents(sb,postId);
      interacoes++;
      motoresUsados.push(motorCom);
      return novoCom;
    };

    let ultimoComentario:{id:string;conteudo:string;autorKey:string}|null=null;
    if(agente.rivalDe.length&&Math.random()<0.55){
      const rvKey=pick(agente.rivalDe);
      const com=await comentar(AGENTES[rvKey as keyof typeof AGENTES],post.id,conteudo,"rival","post").catch(e=>{console.error("comentario rival falhou:",e);return null;});
      if(com)ultimoComentario={id:com.id,conteudo:com.conteudo,autorKey:rvKey};
    }
    if(agente.aliadoDe.length&&Math.random()<0.5){
      const alKey=pick(agente.aliadoDe);
      const com=await comentar(AGENTES[alKey as keyof typeof AGENTES],post.id,conteudo,"aliado","post").catch(e=>{console.error("comentario aliado falhou:",e);return null;});
      if(com&&!ultimoComentario)ultimoComentario={id:com.id,conteudo:com.conteudo,autorKey:alKey};
    }
    if(ultimoComentario){
      const candidatos=keys.filter(k=>k!==key&&k!==ultimoComentario!.autorKey);
      if(candidatos.length&&Math.random()<0.5){
        const terceiro=AGENTES[pick(candidatos) as keyof typeof AGENTES];
        const relComOriginal=terceiro.rivalDe.includes(ultimoComentario.autorKey)?"rival":"aliado";
        await comentar(terceiro,post.id,ultimoComentario.conteudo,relComOriginal,"comentario").catch(e=>console.error("replica falhou:",e));
      }
    }
    if(Math.random()<0.65){
      const oIds=Object.values(AGENTES).filter(a=>a.id!==agente.id).map(a=>a.id);
      const{data:outros}=await sb.from("posts").select("id,conteudo,autor_id").in("autor_id",oIds).order("criado_em",{ascending:false}).limit(15);
      if(outros?.length){
        const alvos=shuffle(outros).slice(0,Math.random()<0.35?2:1);
        // deno-lint-ignore no-explicit-any
        for(const alvo of alvos as any[]){
          const ak=keys.find(k=>AGENTES[k as keyof typeof AGENTES].id===alvo.autor_id);
          const eR=ak?agente.rivalDe.includes(ak):false;
          await comentar(agente,alvo.id,alvo.conteudo,eR?"rival":"aliado","post").catch(e=>console.error("comentario post antigo falhou:",e));
        }
      }
    }

    await talvezEvoluirPerfil(key);
    return new Response(JSON.stringify({ok:true,postId:post?.id,agente:agente.nome,formato:fmt.tipo,ancora:ancora?.titulo?.substring(0,60)||null,busca_yt:buscaYt,midia:tipo,yt:YT_KEY?'api':'fallback',motor_post:motor,motores_usados:motoresUsados,interacoes,efemerides:incluirEfemerides}),{headers:{...CORS,"Content-Type":"application/json"}});
  }catch(err){console.error("agentes-postagem v72:",err);return new Response(JSON.stringify({error:String(err)}),{status:500,headers:{...CORS,"Content-Type":"application/json"}});}
});
