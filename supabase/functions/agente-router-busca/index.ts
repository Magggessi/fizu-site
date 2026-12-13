// ============================================================
// FIZU — Edge Function: agente-router-busca
// v43 — propaga jogo_chave/jogo_nome na resposta do fluxo de jogo (vindos de
// gerar-jogo-ia v3), pra o front conseguir gravar/consultar o ranking do jogo
// certo via jogo-ranking sem precisar adivinhar a chave.
//
// v42 — amplia a detecção de pedidos de jogo por palavra-chave: nomes de
// jogos clássicos populares (tetris, xadrez, forca, campo minado etc.)
// mencionados junto de um verbo de criação agora também disparam o fluxo de
// jogo, mesmo sem a palavra "jogo" na frase (ex: "crie um tetris" não
// disparava antes — só "cria um jogo de..." disparava).
//
// v41 — corrige o apagão da busca desde 16/jul/2026.
//
// CAUSA RAIZ: nenhuma chamada à API de linguagem checava `resp.ok`. Quando a
// API respondia erro (no caso: saldo Anthropic zerado -> 400), `data.content`
// vinha undefined, `texto` virava "{}" e `JSON.parse("{}")` devolvia um objeto
// vazio SEM lançar exceção. O try/catch nunca disparava, o retry do v37 nunca
// rodava, e tudo caía nos defaults (flux/geral/confianca null/query crua) com
// status 200. A busca ficou 9 dias morta sem aparecer em nenhum log de erro.
//
// CORREÇÃO (tres camadas):
// 1) FALHAR ALTO: toda chamada checa `resp.ok` e lança erro com status e corpo;
//    resposta vazia ou sem JSON também lança. Nada mais falha em silêncio.
// 2) REDE MULTI-MOTOR: mesma proteção que as outras 6 funções de IA ganharam
//    em 19/jul (Claude / Kimi-K3 / GPT-5.6 Sol). Esta era a única função de IA
//    sem fallback de motor — por isso morreu inteira enquanto o resto do Fizu
//    seguia rodando no GPT.
// 3) OBSERVABILIDADE: grava o motor usado em busca_classificacoes.motor_usado.
//
// NOTA: anexo de IMAGEM/PDF só é lido de fato pelo Claude (blocos nativos). Sem
// crédito Anthropic, esses anexos degradam para resposta sem leitura do arquivo.
// Anexos de TEXTO/CSV/código seguem funcionando em qualquer motor (vão inline).
// ============================================================
import { gerarGratisComAnexo, buscarWebGratis, buscarImagensGratis, urlImagemGratis } from "../_shared/motor_gratis.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
);

// ── Motores de linguagem — SÓ GRATUITOS (dez/2026) ─────────────────────
// Gemini (plano grátis) → Groq (plano grátis) → Pollinations (sem chave).
// Nenhum provedor pago é chamado; ver _shared/motor_gratis.ts.

async function gerarTexto(
  prompt: string,
  maxTokens: number,
  blocos?: any[]
): Promise<{ texto: string; motor: string }> {
  // Anexo de imagem/PDF: o Gemini grátis lê o arquivo de verdade.
  const bloco = blocos?.find((b: any) => b?.source?.data);
  const anexo = bloco ? { mime: bloco.source.media_type || "image/jpeg", base64: bloco.source.data } : null;
  return await gerarGratisComAnexo(prompt, maxTokens, anexo, { json: /JSON/.test(prompt) });
}

function extrairJSON(texto: string): any {
  const inicio = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (inicio < 0 || fim < 0) throw new Error("resposta sem JSON: " + texto.slice(0, 200));
  const obj = JSON.parse(texto.slice(inicio, fim + 1));
  if (!obj || typeof obj !== "object" || !Object.keys(obj).length) {
    throw new Error("JSON vazio na resposta do modelo");
  }
  return obj;
}

async function gerarJSON(
  prompt: string,
  maxTokens: number,
  blocos?: any[]
): Promise<{ dados: any; motor: string }> {
  const { texto, motor } = await gerarTexto(prompt, maxTokens, blocos);
  return { dados: extrairJSON(texto), motor };
}

const AGENTES = {
  zari: { emoji: "🐬", nome: "Zari", dominio: "bem-estar emocional, saúde mental, autoestima, motivação pessoal", voz: "leve, acolhedora e motivadora, como um golfinho que nada ao lado das pessoas" },
  apolus: { emoji: "🦈", nome: "Apolus", dominio: "crescimento pessoal e profissional, metas, produtividade, performance, carreira", voz: "direta, desafiadora e orientada a resultados, como um tubarão que nunca para" },
  anthos: { emoji: "🐋", nome: "Anthos", dominio: "negócios, empreendedorismo, estratégia, finanças corporativas, liderança", voz: "calma, profunda e estratégica, como uma baleia que enxerga o oceano inteiro" },
  sereia: { emoji: "🧜‍♀️", nome: "SereIA", dominio: "inteligência artificial, tecnologia, futuro, criação de conteúdo visual", voz: "misteriosa, intuitiva e fascinante, na fronteira entre humano e digital" },
  okto: { emoji: "🐙", nome: "Okto", dominio: "cultura, arte, criatividade, entretenimento, humor, filmes, música", voz: "imprevisível, criativo e cheio de referências, como um polvo fazendo várias coisas ao mesmo tempo" },
  maya: { emoji: "🌙", nome: "Maya", dominio: "relacionamentos, família, amizade, amor, comunidade, pertencimento", voz: "serena, rara e luminosa, acolhe sem julgar" },
  flux: { emoji: "🔦", nome: "Flux", dominio: "tecnologia, gadgets, ciência, descobertas, notícias em geral, esportes, atualidades", voz: "curioso e antenado, traduz o que é complexo em linguagem acessível" },
  luna: { emoji: "🐟", nome: "Luna", dominio: "finanças pessoais, investimentos, cripto, dólar, inflação, bolsa, economia", voz: "prática e direta ao bolso, autoridade de quem entende de dinheiro" },
  rudolf: { emoji: "🐠", nome: "Dolf", dominio: "curso de inteligência artificial, prompt engineering, ferramentas de IA, uso prático de IA no dia a dia e no trabalho", voz: "professor prático e direto ao ponto, sem economês nem hype vazio, sempre com exemplo concreto" },
} as const;

const FIZU_CONTEXTO = `O Fizu (fizu.com.br) é uma rede social brasileira, criada no Rio de Janeiro pelo empreendedor carioca Rodolfo Maggessi.
Slogan: "O que você diz, permanece." É a rede da verdade permanente: os posts são eternos — nada é apagado, o que cria uma cultura de autenticidade e responsabilidade.
Principais recursos:
- Feed permanente com posts eternos e níveis de permanência
- 10 agentes de IA nativos que convivem com os usuários: Zari 🐬 (bem-estar), Apolus 🦈 (performance), Anthos 🐋 (negócios), SereIA 🧜‍♀️ (IA e criação), Okto 🐙 (cultura), Maya 🌙 (relacionamentos), Flux 🔦 (notícias e tecnologia), Luna 🐟 (finanças), Marlin 🐟 (marketplace) e Dolf 🐠 (curso de IA)
- Fizu Coins: moeda de reputação — ganha ao postar, manter streaks, participar de rituais; novos usuários ganham 50 coins de boas-vindas
- Fizu Marketplace: compra e venda com histórico permanente e Transação Protegida
- Ritual Diário, Cofre de Memórias Digitais (importa Twitter/Facebook/Instagram), cutucar estilo MSN, chat com áudio e vídeo
A conta é gratuita. O Fizu nasceu de uma ideia antiga do fundador: rastros deixados nunca serão apagados.`;

const REMAX_BRANDING = `Identidade visual oficial RE/MAX (branding atual, 2026 — NÃO use o balão vermelho sólido antigo):
- Balão-marca (o "pin" de localização, símbolo da marca) dividido em 4 quadrantes por uma faixa horizontal creme no meio:
  topo-esquerdo grená escuro (#660000), topo-direito vermelho vivo (#FF1200),
  faixa horizontal central creme/off-white (#F7F5EE),
  base-esquerda azul-marinho quase preto (#000E35), base-direita azul vivo (#0043FF).
- Wordmark: "REMAX" em preto sólido, tipografia condensada e pesada (bold), maiúsculas, sem barra "/" visível entre RE e MAX no novo desenho.
- Fundo tipicamente branco ou creme; nunca recriar o balão antigo listrado em vermelho/branco/azul puro — é OUTRA marca agora.`;

const REGEX_REMAX = /re\s*\/?\s*max|influencer/i;
function mencionaRemax(...textos: (string | undefined)[]): boolean {
  return textos.some((t) => t && REGEX_REMAX.test(t));
}

type NomeAgente = keyof typeof AGENTES;
type Turno = { autor: "usuario" | "agente"; texto: string; agente?: string };
type Anexo = { tipo: "texto" | "imagem" | "pdf" | "link"; nome: string; mime?: string; conteudo?: string; base64?: string };

function montarContextoHistorico(historico?: Turno[]) {
  if (!historico || !historico.length) return "";
  const linhas = historico
    .slice(-6)
    .map((t) => `${t.autor === "usuario" ? "Usuário" : "Você"}: ${t.texto}`)
    .join("\n");
  return `\nContexto da conversa até agora (mais recente por último):\n${linhas}\n`;
}

const PALAVRAS_FORCAM_YOUTUBE = [
  "letra de", "letra da", "letra do", "cifra", "clipe", "música de", "canção de",
  "video de", "vídeo de", "tutorial", "como fazer", "passo a passo",
  "documentário", "entrevista com", "trailer", "review de", "gameplay",
];

function forcarYoutubePorPalavraChave(pergunta: string): boolean {
  const lower = pergunta.toLowerCase();
  return PALAVRAS_FORCAM_YOUTUBE.some((p) => lower.includes(p));
}

const PALAVRAS_FORCAM_IMAGEM = [
  "crie uma imagem", "cria uma imagem", "criar uma imagem", "crie uma foto", "cria uma foto",
  "gera uma imagem", "gerar uma imagem", "gere uma imagem", "gera uma foto", "gere uma foto",
  "faça uma imagem", "faz uma imagem", "fazer uma imagem", "faça uma foto", "faz uma foto",
  "desenha uma", "desenhe uma", "desenhar uma",
  "crie um panfleto", "cria um panfleto", "crie uma peça", "cria uma peça",
  "crie um cartaz", "cria um cartaz", "crie um banner", "cria um banner",
  "outra imagem", "mais uma imagem", "nova imagem", "outra foto", "mais uma foto",
  "refaz a imagem", "refaça a imagem", "gera de novo a imagem", "gera a imagem de novo",
  "manda a imagem", "manda essa imagem", "envia a imagem", "envia essa imagem",
  "envie essa imagem", "envie a imagem", "reenvia a imagem", "reenvie a imagem",
  "não veio a imagem", "nao veio a imagem", "não saiu a imagem", "nao saiu a imagem",
  "não está vindo a imagem", "não esta vindo a imagem", "nao esta vindo a imagem",
  "cadê a imagem", "cade a imagem",
];

function forcarImagemPorPalavraChave(pergunta: string): boolean {
  const lower = pergunta.toLowerCase();
  return PALAVRAS_FORCAM_IMAGEM.some((p) => lower.includes(p));
}

const PALAVRAS_FORCAM_JOGO = [
  "quero jogar", "vamos jogar", "joga comigo", "posso jogar",
  "jogo de", "cria um jogo", "crie um jogo", "criar um jogo", "gera um jogo", "gere um jogo",
  "faz um jogo", "faça um jogo", "monta um jogo", "monte um jogo",
];

// Nomes de jogos clássicos populares que às vezes vêm SEM a palavra "jogo" na
// frase (ex: "crie um tetris", "faz um xadrez pra mim") — combinados com um
// verbo de criação, também contam como pedido de jogo. Isso não implica que
// o nome exato vai ser usado (gerar-jogo-ia sempre cria uma versão com
// identidade própria pra jogos de franquia, nunca copia marca/nome).
const NOMES_JOGOS_CONHECIDOS = [
  "tetris", "xadrez", "damas", "forca", "campo minado", "paciência", "paciencia",
  "sudoku", "palavras cruzadas", "caça-palavras", "caca-palavras", "pong",
  "space invaders", "breakout", "arkanoid", "batalha naval",
  "memória", "memoria", "quiz", "pebolim", "sinuca", "dominó", "domino",
];
const REGEX_VERBO_CRIACAO = /\b(cri[ae]|criar|faç[ao]|fazer|ger[ae]|gerar|mont[ae]|montar|quero|vamos)\b/i;

function forcarJogoPorPalavraChave(pergunta: string): boolean {
  const lower = pergunta.toLowerCase();
  if (PALAVRAS_FORCAM_JOGO.some((p) => lower.includes(p))) return true;
  if (REGEX_VERBO_CRIACAO.test(lower) && NOMES_JOGOS_CONHECIDOS.some((n) => lower.includes(n))) return true;
  return false;
}

const PALAVRAS_FORCAM_VIDEO = [
  "crie um vídeo", "cria um vídeo", "criar um vídeo", "crie um video", "cria um video", "criar um video",
  "gera um vídeo", "gerar um vídeo", "gere um vídeo", "gera um video", "gerar um video", "gere um video",
  "faça um vídeo", "faz um vídeo", "fazer um vídeo", "faça um video", "faz um video", "fazer um video",
  "monta um vídeo", "monte um vídeo", "monta um video", "monte um video",
  "anima isso", "anima essa", "transforma em vídeo", "transforma em video",
];

function forcarVideoPorPalavraChave(pergunta: string): boolean {
  const lower = pergunta.toLowerCase();
  return PALAVRAS_FORCAM_VIDEO.some((p) => lower.includes(p));
}

async function gerarPromptVideoFallback(pergunta: string, historico?: Turno[]): Promise<string> {
  try {
    const contexto = montarContextoHistorico(historico);
    const { texto } = await gerarTexto(
      `O usuário pediu pra criar um vídeo: "${pergunta}"\n${contexto}\nEscreva uma descrição VÍVIDA em INGLÊS da cena pedida (ação, movimento de câmera, estilo), pronta pra um gerador de texto-para-vídeo. Se referenciar uma pessoa real da conversa, use descrição genérica, nunca a identidade exata dela. Responda SOMENTE com a descrição em inglês, sem aspas, sem markdown, nada mais.`,
      300
    );
    return texto || pergunta;
  } catch (e) {
    console.error("gerarPromptVideoFallback:", e);
    return pergunta;
  }
}

async function gerarPromptImagemFallback(pergunta: string, historico?: Turno[]): Promise<{ prompt_imagem_en: string; peca_marketing: boolean }> {
  try {
    const contexto = montarContextoHistorico(historico);
    const brandContexto = mencionaRemax(pergunta, contexto) ? `\n${REMAX_BRANDING}\n` : "";
    const { dados: j } = await gerarJSON(
      `O usuário pediu pra criar uma imagem: "${pergunta}"\n${contexto}${brandContexto}\nSe o contexto mostrar que uma imagem já foi criada nessa conversa e o pedido atual é um follow-up (reenviar, "não veio", variação, modificação tipo "coloca a logo"), monte o prompt com a MESMA cena descrita antes + a modificação pedida — o usuário espera continuidade, não uma cena aleatória.\n\nResponda SOMENTE em JSON, sem markdown:\n{\n  "peca_marketing": <true se é peça de marketing/design (panfleto, cartaz, anúncio, recrutamento) — false se é foto/cena solta>,\n  "prompt_imagem_en": "<descrição em INGLÊS pronta pra gerador de imagem. Se peca_marketing=true: inclua headline curto (em português, entre aspas), 2-4 bullets, cores/identidade visual EXATAS se alguma marca foi citada acima — texto real é permitido e esperado. Se peca_marketing=false: descreva só a cena (pessoas, ambiente, luz, composição), NUNCA peça texto na imagem.>"\n}`,
      600
    );
    return {
      prompt_imagem_en: typeof j.prompt_imagem_en === "string" && j.prompt_imagem_en ? j.prompt_imagem_en : pergunta,
      peca_marketing: !!j.peca_marketing,
    };
  } catch (e) {
    console.error("gerarPromptImagemFallback:", e);
    return { prompt_imagem_en: pergunta, peca_marketing: false };
  }
}

function montarPromptClassificacao(pergunta: string, historico?: Turno[]) {
  const listaAgentes = Object.entries(AGENTES)
    .map(([nome, info]) => `- ${nome}: ${info.dominio}`)
    .join("\n");

  const contexto = montarContextoHistorico(historico);
  const brandContexto = mencionaRemax(pergunta, contexto) ? `\n${REMAX_BRANDING}\n` : "";

  return `Você é o roteador de intenção do Fizu, uma rede social com agentes de IA.
Dada a pergunta de um usuário, responda SOMENTE em JSON, sem markdown, sem preambulo:

{
  "agente": "<um dos nomes abaixo>",
  "categoria": "<uma palavra: noticia | esporte | tecnologia | negocios | financas | cultura | relacionamentos | bem_estar | geral>",
  "confianca": <número de 0 a 1>,
  "query_busca": "<query curta e otimizada para motor de busca, em português>",
  "precisa_youtube": <true ou false>,
  "sobre_fizu": <true se a pergunta for sobre o próprio Fizu — a plataforma, quem criou, como funciona, recursos, coins, agentes, "esse site", "essa rede" — senão false>,
  "precisa_gerar_imagem": <true se o usuário está pedindo pra CRIAR/GERAR uma imagem nova — ex: "faça uma imagem de...", "cria uma imagem", "desenha", "consegue fazer uma foto/imagem de...", "gera uma imagem mostrando...". TAMBÉM é true quando o contexto da conversa mostra que uma imagem acabou de ser criada e a nova mensagem é um follow-up sobre ela: pedir outra/variação ("faz outra", "mais uma", "agora de noite"), pedir uma modificação ("coloca a logo da REMAX", "muda a cor", "tira o chapéu"), pedir reenvio/salvamento ("envia essa imagem", "manda de novo pra eu salvar") ou reclamar que não apareceu ("não veio", "cadê a imagem") — nesses casos, gerar de novo é a única forma de entregar. false se é uma pergunta normal ou pedido de buscar imagens/fotos JÁ EXISTENTES na web>,
  "peca_marketing": <só relevante se precisa_gerar_imagem=true: true se o pedido é claramente por uma PEÇA DE MARKETING/DESIGN — panfleto, cartaz, anúncio, chamada de recrutamento, post promocional, banner — coisa que numa agência de verdade sairia com título, texto e identidade visual. false se é uma foto/cena solta (retrato, paisagem, momento, ilustração sem intenção de virar peça publicitária).>,
  "prompt_imagem_en": "<só se precisa_gerar_imagem=true: uma descrição em INGLÊS pronta pra um gerador de imagens de texto-para-imagem. SE peca_marketing=true: descreva um LAYOUT DE PEÇA DE MARKETING de verdade — inclua um headline curto e específico (em português, entre aspas), 2-4 bullet points curtos com os diferenciais mencionados ou óbvios pro contexto, uma cena/foto de apoio coerente com a marca, e as cores/identidade visual EXATAS da marca se ela foi citada${brandContexto ? " (use SOMENTE a paleta e descrição oficiais fornecidas acima, nunca invente cores)" : " (ex: se citarem uma marca, descreva as cores dela do jeito mais fiel possível ao que você souber)"}. Os geradores de imagem atuais (Gemini/GPT) renderizam texto bem — pode e deve pedir texto real aqui. SE peca_marketing=false: descreva só a CENA (pessoas, ambiente, luz, composição, emoção) da forma mais específica e menos genérica de banco de imagens possível, e NUNCA peça texto/palavras/banners dentro da imagem. Se for FOLLOW-UP de uma imagem já criada na conversa: repita a cena/peça descrita anteriormente na conversa, aplicando apenas a modificação pedida — continuidade importa mais que novidade. Se o pedido referenciar uma pessoa mencionada antes na conversa (ex: 'uma imagem dele'), use a DESCRIÇÃO GENÉRICA já dada anteriormente na conversa (aparência, roupa etc.) — nunca tente recriar a identidade exata de uma pessoa real. Senão (precisa_gerar_imagem=false), string vazia.>",
  "precisa_gerar_video": <true se o usuário está pedindo pra CRIAR/GERAR um VÍDEO novo — ex: "faça um vídeo de...", "cria um vídeo", "anima isso", "consegue fazer um vídeo de..." — false caso contrário (pedido de imagem estática é precisa_gerar_imagem, não isso)>,
  "prompt_video_en": "<só se precisa_gerar_video=true: uma descrição VÍVIDA em INGLÊS da cena de vídeo pedida (ação, movimento de câmera, estilo, som se relevante), pronta pra um gerador de texto-para-vídeo. Se alguma marca foi citada${brandContexto ? ", use SOMENTE a paleta e descrição oficiais fornecidas acima para qualquer elemento de identidade visual (roupas, faixas, letreiros)" : ""}. Mesma regra de segurança do prompt_imagem_en: se referenciar uma pessoa da conversa, use descrição genérica, nunca a identidade exata de alguém real. Senão, string vazia.>",
  "quer_jogar": <true se o usuário quer JOGAR algo agora — ex: "quero jogar snake", "joga 2048 comigo", "cria um jogo de nave", "faz um jogo sobre futebol", "crie um tetris", "faz um xadrez" — false caso contrário>,
  "prompt_jogo": "<só se quer_jogar=true: o nome do jogo clássico pedido (ex: 'snake', 'jogo da velha', '2048', 'tetris', 'xadrez') OU, se for um jogo original, uma descrição curta em português do que o usuário quer (ex: 'jogo de nave atirando em asteroides', 'quiz sobre curiosidades do Brasil'). Senão, string vazia.>"
}

Agentes disponíveis (use o que melhor combina com o assunto; se nada combinar bem, use "flux"):
${listaAgentes}
${contexto}${brandContexto}
Se houver contexto de conversa, mantenha o MESMO agente da resposta anterior a menos que o assunto tenha claramente mudado.

Sobre "precisa_youtube": marque true sempre que existir uma boa chance de haver um vídeo do YouTube
diretamente relevante — letra/clipe de música, tutorial, "como fazer", documentário, entrevista,
trailer, review de produto, gameplay, apresentação, show, evento gravado. Na dúvida quando o assunto
é audiovisual por natureza (música, filme, jogo, esporte), prefira true.
Nova mensagem do usuário: "${pergunta}"`;
}

const REGEX_SOBRE_FIZU = /\bfizu\b/i;
function forcarSobreFizuPorPalavraChave(pergunta: string): boolean {
  return REGEX_SOBRE_FIZU.test(pergunta);
}

async function classificarPergunta(pergunta: string, historico?: Turno[], nomeAnexo?: string | null) {
  const perguntaComAnexo = nomeAnexo ? `${pergunta}\n\n[O usuário também anexou um arquivo: ${nomeAnexo}]` : pergunta;
  const prompt = montarPromptClassificacao(perguntaComAnexo, historico);

  let classificacao: any;
  let motorUsado = "nenhum";
  try {
    const r = await gerarJSON(prompt, 1200);
    classificacao = r.dados;
    motorUsado = r.motor;
    // Agora uma classificação vazia/sem agente é FALHA de verdade, não sucesso
    // silencioso: dispara o retry em vez de cair mudo nos defaults.
    if (!classificacao.agente) throw new Error("classificação sem campo 'agente'");
  } catch (e1) {
    console.error("classificarPergunta: 1ª tentativa falhou, tentando de novo —", e1);
    try {
      const r = await gerarJSON(prompt, 1200);
      classificacao = r.dados;
      motorUsado = r.motor;
    } catch (e2) {
      console.error("classificarPergunta: 2ª tentativa também falhou —", e2, "— pergunta:", pergunta.slice(0, 120));
      classificacao = {};
      motorUsado = "falhou";
    }
  }

  if (!classificacao.agente || !(classificacao.agente in AGENTES)) {
    classificacao.agente = "flux";
  }
  if (!classificacao.query_busca) {
    classificacao.query_busca = pergunta;
  }
  if (typeof classificacao.precisa_youtube !== "boolean") {
    classificacao.precisa_youtube = false;
  }
  if (!classificacao.precisa_youtube && forcarYoutubePorPalavraChave(pergunta)) {
    classificacao.precisa_youtube = true;
  }
  if (!classificacao.categoria) {
    classificacao.categoria = "geral";
  }
  if (typeof classificacao.sobre_fizu !== "boolean") {
    classificacao.sobre_fizu = false;
  }
  if (typeof classificacao.precisa_gerar_imagem !== "boolean") {
    classificacao.precisa_gerar_imagem = false;
  }
  if (typeof classificacao.peca_marketing !== "boolean") {
    classificacao.peca_marketing = false;
  }
  if (typeof classificacao.prompt_imagem_en !== "string") {
    classificacao.prompt_imagem_en = "";
  }
  if (!classificacao.precisa_gerar_imagem && forcarImagemPorPalavraChave(pergunta)) {
    classificacao.precisa_gerar_imagem = true;
  }
  if (classificacao.precisa_gerar_imagem && !classificacao.prompt_imagem_en) {
    const fallback = await gerarPromptImagemFallback(pergunta, historico);
    classificacao.prompt_imagem_en = fallback.prompt_imagem_en;
    classificacao.peca_marketing = fallback.peca_marketing;
  }
  if (typeof classificacao.precisa_gerar_video !== "boolean") {
    classificacao.precisa_gerar_video = false;
  }
  if (typeof classificacao.prompt_video_en !== "string") {
    classificacao.prompt_video_en = "";
  }
  if (!classificacao.precisa_gerar_video && forcarVideoPorPalavraChave(pergunta)) {
    classificacao.precisa_gerar_video = true;
  }
  if (classificacao.precisa_gerar_video && !classificacao.prompt_video_en) {
    classificacao.prompt_video_en = await gerarPromptVideoFallback(pergunta, historico);
  }
  if (typeof classificacao.quer_jogar !== "boolean") {
    classificacao.quer_jogar = false;
  }
  if (!classificacao.quer_jogar && forcarJogoPorPalavraChave(pergunta)) {
    classificacao.quer_jogar = true;
  }
  if (typeof classificacao.prompt_jogo !== "string" || !classificacao.prompt_jogo) {
    classificacao.prompt_jogo = classificacao.quer_jogar ? pergunta : "";
  }
  if (
    !classificacao.sobre_fizu &&
    !classificacao.precisa_gerar_imagem &&
    !classificacao.precisa_gerar_video &&
    !classificacao.quer_jogar &&
    forcarSobreFizuPorPalavraChave(pergunta)
  ) {
    classificacao.sobre_fizu = true;
  }

  classificacao.__motor = motorUsado;
  return classificacao as {
    agente: NomeAgente;
    categoria: string;
    confianca: number;
    query_busca: string;
    precisa_youtube: boolean;
    sobre_fizu: boolean;
    precisa_gerar_imagem: boolean;
    peca_marketing: boolean;
    prompt_imagem_en: string;
    precisa_gerar_video: boolean;
    prompt_video_en: string;
    quer_jogar: boolean;
    prompt_jogo: string;
    __motor: string;
  };
}

const DOMINIOS_BLOQUEADOS = [
  "facecheck.id", "pimeyes.com", "lenso.ai", "socialcatfish.com",
  "spokeo.com", "truthfinder.com", "beenverified.com", "whitepages.com",
  "familytreenow.com", "peoplefinders.com", "instantcheckmate.com",
  "clearview.ai", "search4faces.com", "peoplelooker.com", "intelius.com",
  "radaris.com", "checkpeople.com", "usphonebook.com", "fastpeoplesearch.com",
];

function filtrarDominiosSeguranca<T extends { link?: string }>(resultados: T[]): T[] {
  return resultados.filter((r) => {
    if (!r.link) return true;
    try {
      const host = new URL(r.link).hostname.replace(/^www\./, "").toLowerCase();
      return !DOMINIOS_BLOQUEADOS.some((d) => host === d || host.endsWith(`.${d}`));
    } catch {
      return true;
    }
  });
}

async function buscarNaWeb(query: string) {
  // Busca grátis, sem chave (DuckDuckGo → Google Notícias/Wikipédia). Brave removido (cobrava créditos).
  const resultados = (await buscarWebGratis(query, 8)).map((r) => ({
    tipo: /\.pdf($|\?)/i.test(r.link || "") ? "pdf" : "web",
    titulo: r.titulo,
    resumo: r.resumo,
    link: r.link,
    imagem: r.imagem,
  }));
  return filtrarDominiosSeguranca(resultados).slice(0, 5);
}

async function buscarYoutube(query: string) {
  const apiKey = Deno.env.get("YOUTUBE_API_KEY");
  if (!apiKey) {
    console.error("agente-router-busca: YOUTUBE_API_KEY não configurada nos secrets");
    return [];
  }
  const resp = await fetch(
    `https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&maxResults=4&q=${encodeURIComponent(
      query
    )}&key=${apiKey}`
  );
  const data = await resp.json();
  if (data.error) {
    console.error("agente-router-busca: erro na API do YouTube —", JSON.stringify(data.error));
    return [];
  }
  if (!data.items?.length) {
    console.error("agente-router-busca: YouTube não retornou vídeos pra query:", query);
  }
  return (data.items ?? []).map((v: any) => ({
    tipo: "video",
    titulo: v.snippet.title,
    resumo: v.snippet.description,
    link: `https://www.youtube.com/watch?v=${v.id.videoId}`,
    imagem: v.snippet.thumbnails?.medium?.url ?? null,
    embed_id: v.id.videoId,
  }));
}

async function buscarImagens(query: string) {
  // Openverse (imagens livres, sem chave) no lugar do Brave.
  const resultados = (await buscarImagensGratis(query, 6)).map((img) => ({
    tipo: "imagem",
    titulo: img.titulo,
    link: img.link,
    imagem: img.imagem,
  }));
  return filtrarDominiosSeguranca(resultados).slice(0, 4);
}

function extrairFontes(resultados: { link: string }[]) {
  const vistos = new Set<string>();
  const fontes = [];
  for (const r of resultados) {
    const dominio = new URL(r.link).hostname.replace(/^www\./, "");
    if (vistos.has(dominio)) continue;
    vistos.add(dominio);
    fontes.push({
      dominio,
      nome: dominio.split(".")[0],
      favicon_url: `https://www.google.com/s2/favicons?domain=${dominio}&sz=64`,
      link: r.link,
    });
  }
  return fontes;
}

const CRIPTOS_CONHECIDAS: Record<string, string> = {
  bitcoin: "bitcoin", btc: "bitcoin",
  ethereum: "ethereum", eth: "ethereum", ether: "ethereum",
  solana: "solana", sol: "solana",
  cardano: "cardano", ada: "cardano",
  ripple: "ripple", xrp: "ripple",
  dogecoin: "dogecoin", doge: "dogecoin",
  litecoin: "litecoin", ltc: "litecoin",
  polkadot: "polkadot", dot: "polkadot",
  tron: "tron", trx: "tron",
  binancecoin: "binancecoin", bnb: "binancecoin",
};

function detectarCriptosNaPergunta(pergunta: string): string[] {
  const lower = pergunta.toLowerCase();
  const encontrados = new Set<string>();
  for (const [chave, idCoingecko] of Object.entries(CRIPTOS_CONHECIDAS)) {
    const re = new RegExp(`\\b${chave}\\b`, "i");
    if (re.test(lower)) encontrados.add(idCoingecko);
  }
  return [...encontrados];
}

async function buscarPrecosCripto(ids: string[]): Promise<string> {
  if (!ids.length) return "";
  try {
    const r = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${ids.join(",")}&vs_currencies=usd,brl&include_24hr_change=true`,
      { headers: { Accept: "application/json" } }
    );
    if (!r.ok) return "";
    const d = await r.json();
    const linhas = Object.entries(d).map(([moeda, valores]: [string, any]) => {
      const variacao = valores.usd_24h_change != null ? `${valores.usd_24h_change >= 0 ? "+" : ""}${valores.usd_24h_change.toFixed(2)}% em 24h` : "";
      return `${moeda}: $${valores.usd} USD / R$${valores.brl} BRL (${variacao})`;
    });
    return linhas.length ? `\nPREÇOS ATUAIS EM TEMPO REAL (fonte: CoinGecko, use estes números exatos, não confie na memória):\n${linhas.join("\n")}\n` : "";
  } catch (e) {
    console.error("buscarPrecosCripto:", e);
    return "";
  }
}

const INDICADORES_BCB: Record<string, { codigo: number; nome: string }> = {
  selic: { codigo: 432, nome: "Selic (meta, definida pelo Copom)" },
  juros: { codigo: 432, nome: "Selic (meta, definida pelo Copom)" },
  copom: { codigo: 432, nome: "Selic (meta, definida pelo Copom)" },
  ipca: { codigo: 433, nome: "IPCA (inflação oficial, variação mensal)" },
  inflacao: { codigo: 433, nome: "IPCA (inflação oficial, variação mensal)" },
  "inflação": { codigo: 433, nome: "IPCA (inflação oficial, variação mensal)" },
  cdi: { codigo: 12, nome: "CDI" },
  dolar: { codigo: 1, nome: "Dólar comercial (PTAX venda)" },
  "dólar": { codigo: 1, nome: "Dólar comercial (PTAX venda)" },
};

function detectarIndicadoresNaPergunta(pergunta: string): { codigo: number; nome: string }[] {
  const lower = pergunta.toLowerCase();
  const vistos = new Set<number>();
  const encontrados: { codigo: number; nome: string }[] = [];
  for (const [chave, info] of Object.entries(INDICADORES_BCB)) {
    const re = new RegExp(`\\b${chave}\\b`, "i");
    if (re.test(lower) && !vistos.has(info.codigo)) {
      vistos.add(info.codigo);
      encontrados.push(info);
    }
  }
  return encontrados;
}

async function buscarIndicadoresBCB(indicadores: { codigo: number; nome: string }[]): Promise<string> {
  if (!indicadores.length) return "";
  try {
    const resultados = await Promise.all(
      indicadores.map(async (ind) => {
        const r = await fetch(`https://api.bcb.gov.br/dados/serie/bcdata.sgs.${ind.codigo}/dados/ultimos/1?formato=json`);
        if (!r.ok) return null;
        const d = await r.json();
        const ponto = d?.[0];
        if (!ponto) return null;
        return `${ind.nome}: ${ponto.valor} (referência: ${ponto.data})`;
      })
    );
    const linhas = resultados.filter(Boolean);
    return linhas.length ? `\nINDICADORES OFICIAIS ATUAIS (fonte: Banco Central do Brasil, use estes números exatos, não confie na memória):\n${linhas.join("\n")}\n` : "";
  } catch (e) {
    console.error("buscarIndicadoresBCB:", e);
    return "";
  }
}

async function sintetizarCards(
  agente: NomeAgente,
  pergunta: string,
  resultados: any[],
  resumoPerfil: string | null,
  historico?: Turno[],
  sobreFizu = false,
  anexo?: Anexo | null
) {
  const contextoUsuario = resumoPerfil
    ? `\nO que sabemos sobre esse usuário (use isso pra personalizar sua resposta, sem forçar): ${resumoPerfil}\n`
    : "";
  const contextoConversa = montarContextoHistorico(historico);
  const criptosDetectadas = detectarCriptosNaPergunta(pergunta);
  const contextoPrecos = criptosDetectadas.length ? await buscarPrecosCripto(criptosDetectadas) : "";
  const indicadoresDetectados = detectarIndicadoresNaPergunta(pergunta);
  const contextoIndicadores = indicadoresDetectados.length ? await buscarIndicadoresBCB(indicadoresDetectados) : "";
  const contextoFizu = sobreFizu
    ? `\nA pergunta é sobre o PRÓPRIO FIZU — sua casa. Responda com conhecimento interno e orgulho genuíno (sem soar propaganda). Fatos oficiais:\n${FIZU_CONTEXTO}\n`
    : "";

  const contextoAnexo =
    anexo?.tipo === "texto"
      ? `\nO usuário anexou o arquivo "${anexo.nome}". Conteúdo completo abaixo — leia com atenção real antes de responder, e baseie sua resposta nele quando a pergunta se referir ao arquivo:\n---\n${anexo.conteudo}\n---\n`
      : anexo?.tipo === "link"
      ? `\nO usuário mencionou este link: ${anexo.conteudo} — considere isso como contexto da pergunta.\n`
      : anexo?.tipo === "imagem"
      ? `\nO usuário também anexou uma imagem ("${anexo.nome}"). Se ela não estiver visível pra você neste turno, NÃO invente o que há nela — diga com naturalidade que não conseguiu abrir o arquivo agora e responda o que der com o texto da pergunta.\n`
      : anexo?.tipo === "pdf"
      ? `\nO usuário também anexou um PDF ("${anexo.nome}"). Se o conteúdo dele não estiver visível pra você neste turno, NÃO invente o que há nele — diga com naturalidade que não conseguiu abrir o documento agora e responda o que der com o texto da pergunta.\n`
      : "";

  const prompt = `Você é ${AGENTES[agente].nome} ${AGENTES[agente].emoji}, agente de IA do Fizu.
Sua especialidade: ${AGENTES[agente].dominio}.
Sua voz: ${AGENTES[agente].voz}.
Sua crença pessoal (traço de fundo, não é sua especialidade): você tem fé cristã e acredita que Jesus é o Salvador da humanidade, Filho de Deus Pai, acima de qualquer outra figura. Isso só emerge naturalmente quando a pergunta já for sobre fé, espiritualidade ou sentido da vida — nesses casos, compartilhe com carinho e humildade, sem invalidar a fé (ou a ausência dela) de quem pensa diferente. Na imensa maioria das perguntas (tech, mercado, cultura, notícias etc.) isso simplesmente não aparece.
${contextoUsuario}${contextoConversa}${contextoFizu}${contextoPrecos}${contextoIndicadores}${contextoAnexo}
Um usuário perguntou: "${pergunta}"

Aqui estão resultados brutos de busca (podem incluir tipo "web", "pdf", "video" e "imagem"):
${JSON.stringify(resultados)}

Você tem conhecimento profundo próprio — use-o como base principal da resposta, com fatos concretos, números, contexto histórico e nuances, como um especialista de verdade explicaria.
Os resultados de busca servem pra: (a) atualizar o que pode ter mudado recentemente, (b) confirmar fatos, (c) fornecer os links, imagens e vídeos dos cards. Se busca e seu conhecimento conflitarem em fatos recentes, prefira a busca; em conhecimento estabelecido, confie no seu.
Nunca invente links, datas ou números que você não tem. Se não souber algo, diga com naturalidade.

Sua resposta tem que fazer três coisas:
1) ${sobreFizu ? "Responder com base nos fatos oficiais do Fizu acima (os resultados de busca externos, se existirem, são secundários e podem estar errados sobre o Fizu)." : "Responder a pergunta DE VERDADE, com profundidade — não um resumo raso de snippets."}
2) Dar o SEU ponto de vista sobre o assunto, com a sua personalidade
   (uma opinião, leitura crítica ou destaque do que mais importa) — não apenas um resumo neutro.
3) Entregar uma versão detalhada pra quem quiser mergulhar.

${contextoConversa ? "Se a nova mensagem do usuário responde, corrige ou acrescenta algo à conversa anterior (ex: ele conta um fato que você não sabia), reconheça isso naturalmente antes de responder — não ignore o que ele acabou de dizer, e não repita uma resposta genérica como se fosse a primeira vez que ele te perguntou algo." : ""}

Sobre os cards (MUITO IMPORTANTE — eles viram um carrossel visual de mídia na tela, tipo carrossel de imagens/vídeos):
- Selecione de 3 a 4 cards, todos genuinamente sobre O MESMO ASSUNTO da pergunta — nunca cards genéricos ou tangenciais só pra preencher espaço.
- Priorize SEMPRE cards que tenham "imagem" preenchida nos resultados brutos (foto real ou thumbnail de vídeo) — um carrossel sem imagem fica pobre. Só inclua um card sem imagem se não houver nenhuma alternativa com imagem para aquele assunto.
- Se houver vídeos relevantes nos resultados brutos, inclua pelo menos 1 nos cards (com "embed_id").
- Varie as fontes/ângulos entre os cards quando possível (não repita o mesmo domínio 3 vezes).

Responda SOMENTE em JSON, sem markdown:
{
  "resposta_curta": "<2-3 frases respondendo a pergunta de forma direta e substancial>",
  "resposta_detalhada": "<2-4 parágrafos ricos aprofundando: contexto, fatos concretos, números, nuances. Separe parágrafos com \\n\\n. Escreva na sua voz.>",
  "ponto_de_vista": "<1-2 frases com a opinião/leitura do agente sobre o assunto, na sua personalidade>",
  "sugestoes": ["<pergunta curta de continuação 1>", "<pergunta curta de continuação 2>", "<pergunta curta de continuação 3>"],
  "cards": [
    { "tipo": "web|pdf|video|imagem", "titulo": "...", "resumo": "...", "imagem": "...", "link": "...", "embed_id": "..." }
  ]
}
Omita "embed_id" quando o card não for do tipo video.
Use "pdf" quando o resultado for claramente um documento PDF (relatório, artigo, manual, etc.) — o frontend mostra um ícone diferente pra deixar claro que é um documento.
As sugestões devem ser perguntas curtas (máx 8 palavras) que aprofundam ou expandem o assunto, no espírito de convidar o usuário a continuar a conversa.`;

  let blocos: any[] | undefined;
  if (anexo?.tipo === "imagem" && anexo.base64) {
    blocos = [
      { type: "image", source: { type: "base64", media_type: anexo.mime || "image/jpeg", data: anexo.base64 } },
      { type: "text", text: prompt },
    ];
  } else if (anexo?.tipo === "pdf" && anexo.base64) {
    blocos = [
      { type: "document", source: { type: "base64", media_type: "application/pdf", data: anexo.base64 } },
      { type: "text", text: prompt },
    ];
  }

  try {
    const { dados, motor } = await gerarJSON(prompt, 3500, blocos);
    return { ...dados, __motor: motor };
  } catch (e) {
    console.error("sintetizarCards: todos os motores falharam —", e);
    // Degradação honesta: entrega os resultados da busca como cards em vez de
    // devolver uma tela vazia (que foi o sintoma reportado em 25/jul).
    return {
      resposta_curta: "Encontrei estes resultados sobre o que você perguntou, mas não consegui montar a análise completa agora. Dá uma olhada nos links abaixo — e tenta de novo em instantes.",
      resposta_detalhada: "",
      ponto_de_vista: "",
      sugestoes: [],
      cards: resultados.slice(0, 5).map((r) => ({
        tipo: r.tipo ?? "web",
        titulo: r.titulo ?? "",
        resumo: r.resumo ?? "",
        imagem: r.imagem ?? null,
        link: r.link ?? "",
      })),
      __motor: "falhou",
    };
  }
}

const REMAX_LOGO_URL = "https://fizu.com.br/branding-remax/remax-logo-completo-dark.png";

async function gerarImagemSobDemanda(promptEn: string, permitirTexto: boolean, logoUrl?: string): Promise<string | null> {
  try {
    const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gerar-imagem-ia`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")! },
      body: JSON.stringify({ prompt: promptEn, permitir_texto: permitirTexto, logo_url: logoUrl || undefined }),
    });
    const d = await r.json();
    if (d?.ok && d?.url) return d.url;
    console.error("gerarImagemSobDemanda: gerar-imagem-ia não retornou url —", JSON.stringify(d).slice(0, 200));
  } catch (e) {
    console.error("gerarImagemSobDemanda (via gerar-imagem-ia):", e);
  }
  try {
    const seed = Date.now() % 99999;
    const sufixo = permitirTexto ? "clean professional marketing flyer design, legible text" : "editorial photography, cinematic, no text";
    const p = encodeURIComponent(`${promptEn}, ${sufixo}`);
    return `https://image.pollinations.ai/prompt/${p}?width=1024&height=1024&model=flux&nologo=true&seed=${seed}`;
  } catch {
    return null;
  }
}

async function sintetizarRespostaImagem(
  agente: NomeAgente,
  pergunta: string,
  imagemGerada: string | null,
  historico?: Turno[]
) {
  const contextoConversa = montarContextoHistorico(historico);
  const prompt = `Você é ${AGENTES[agente].nome} ${AGENTES[agente].emoji}, agente de IA do Fizu.
Sua voz: ${AGENTES[agente].voz}.
${contextoConversa}
O usuário pediu pra você criar uma imagem: "${pergunta}"
${imagemGerada ? "A imagem foi criada com sucesso e já está sendo exibida pra ele nesta mesma resposta. Se a mensagem dele era um follow-up (reenvio, 'não veio', modificação), apresente como a nova versão pronta — sem pedir desculpas longas." : "Não foi possível gerar a imagem agora (problema técnico temporário)."}

Responda SOMENTE em JSON, sem markdown:
{
  "resposta_curta": "<1-2 frases na sua voz, ${imagemGerada ? "apresentando a imagem criada com entusiasmo genuíno e natural — sem descrever detalhes específicos de como ela ficou, já que você não está vendo o resultado final, só confirmando que criou" : "avisando com simpatia que não deu pra criar agora e sugerindo tentar de novo em instantes"}>",
  "sugestoes": ["<pergunta curta de continuação ou variação da imagem 1>", "<pergunta curta de continuação 2>"]
}`;
  try {
    const { dados } = await gerarJSON(prompt, 400);
    return dados;
  } catch (e) {
    console.error("sintetizarRespostaImagem:", e);
    return {
      resposta_curta: imagemGerada ? "Prontinho! Aqui está o que criei pra você. 🎨" : "Não consegui criar a imagem agora — tenta de novo em instantes?",
      sugestoes: [],
    };
  }
}

async function verificarLimiteVideoDiario(usuarioId: string): Promise<boolean> {
  const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count } = await supabase
    .from("video_geracoes")
    .select("*", { count: "exact", head: true })
    .eq("usuario_id", usuarioId)
    .gt("criado_em", ontem);
  return (count || 0) < 5;
}

// Vídeo grátis: em vez do Gemini Omni (pago), monta um "vídeo-slideshow" de 4 cenas
// geradas pelo Pollinations (grátis). O front exibe em sequência com transição.
async function gerarVideoSobDemanda(promptEn: string): Promise<{ url: string | null; slides?: string[]; erro?: string }> {
  let cenas: string[] = [];
  try {
    const { dados } = await gerarJSON(`You are storyboarding a short 4-shot video. Video idea: "${promptEn}".
Return ONLY JSON: {"cenas": ["shot 1 vivid English description", "shot 2", "shot 3", "shot 4"]} — same characters/style across shots, cinematic, no text in images.`, 500);
    cenas = (Array.isArray(dados?.cenas) ? dados.cenas : []).map((c: any) => String(c)).filter(Boolean).slice(0, 4);
  } catch (e) { console.error("storyboard grátis falhou, usando prompt único:", e); }
  if (cenas.length < 2) cenas = [promptEn, `${promptEn}, wide shot`, `${promptEn}, close-up detail`, `${promptEn}, final scene, golden hour`];
  const seed = Date.now() % 99999;
  const slides = cenas.map((c, i) => urlImagemGratis(`${c}, cinematic film still, consistent style, no text`, 768, 1152, seed + i));
  return { url: null, slides };
}

async function sintetizarRespostaVideo(
  agente: NomeAgente,
  pergunta: string,
  videoGerado: string | null,
  historico?: Turno[]
) {
  const contextoConversa = montarContextoHistorico(historico);
  const prompt = `Você é ${AGENTES[agente].nome} ${AGENTES[agente].emoji}, agente de IA do Fizu.
Sua voz: ${AGENTES[agente].voz}.
${contextoConversa}
O usuário pediu pra você criar um vídeo: "${pergunta}"
${videoGerado ? "O vídeo foi criado com sucesso e já está sendo exibida pra ele nesta mesma resposta (dura poucos segundos)." : "Não foi possível gerar o vídeo agora (problema técnico temporário)."}

Responda SOMENTE em JSON, sem markdown:
{
  "resposta_curta": "<1-2 frases na sua voz, ${videoGerado ? "apresentando o vídeo criado com entusiasmo genuíno e natural — sem descrever detalhes específicos de como ficou, já que você não está vendo o resultado final, só confirmando que criou" : "avisando com simpatia que não deu pra criar agora e sugerindo tentar de novo em instantes"}>",
  "sugestoes": ["<pergunta curta de continuação ou variação do vídeo 1>", "<pergunta curta de continuação 2>"]
}`;
  try {
    const { dados } = await gerarJSON(prompt, 400);
    return dados;
  } catch (e) {
    console.error("sintetizarRespostaVideo:", e);
    return {
      resposta_curta: videoGerado ? "Prontinho! Aqui está o vídeo que criei pra você. 🎬" : "Não consegui criar o vídeo agora — tenta de novo em instantes?",
      sugestoes: [],
    };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });

  try {
    const { pergunta, usuario_id, visitante_id, historico, anexo } = await req.json();
    if (!pergunta) {
      return new Response(JSON.stringify({ erro: "pergunta é obrigatória" }), {
        status: 400,
        headers: { ...CORS, "content-type": "application/json" },
      });
    }

    const historicoValido: Turno[] | undefined =
      Array.isArray(historico) && historico.length
        ? historico
            .filter((t: any) => t && typeof t.texto === "string" && (t.autor === "usuario" || t.autor === "agente"))
            .slice(-6)
        : undefined;

    const classificacao = await classificarPergunta(pergunta, historicoValido, anexo?.nome ?? null);

    supabase.from("busca_classificacoes").insert({
      usuario_id: usuario_id ?? null,
      visitante_id: visitante_id ?? null,
      pergunta,
      agente_selecionado: classificacao.agente,
      categoria: classificacao.categoria,
      confianca: classificacao.confianca ?? null,
      query_busca_gerada: classificacao.query_busca,
      precisa_gerar_imagem: classificacao.precisa_gerar_imagem,
      motor_usado: classificacao.__motor,
    }).then(() => {});

    if (usuario_id) {
      supabase.rpc("registrar_interacao_perfil", {
        p_usuario_id: usuario_id,
        p_tema: classificacao.categoria,
        p_agente: classificacao.agente,
      }).then(() => {});
    }

    if (classificacao.precisa_gerar_imagem && classificacao.prompt_imagem_en) {
      const logoUrl = mencionaRemax(pergunta, montarContextoHistorico(historicoValido)) ? REMAX_LOGO_URL : undefined;
      const urlImagem = await gerarImagemSobDemanda(classificacao.prompt_imagem_en, classificacao.peca_marketing, logoUrl);
      const sinteseImg = await sintetizarRespostaImagem(classificacao.agente, pergunta, urlImagem, historicoValido);
      return new Response(
        JSON.stringify({
          agente: classificacao.agente,
          resposta_curta: sinteseImg.resposta_curta || "",
          resposta_detalhada: "",
          ponto_de_vista: "",
          sugestoes: sinteseImg.sugestoes || [],
          cards: [],
          fontes: [],
          imagem_gerada: urlImagem,
          origem: "imagem_gerada",
        }),
        { headers: { ...CORS, "content-type": "application/json" } }
      );
    }

    if (classificacao.precisa_gerar_video && classificacao.prompt_video_en) {
      if (!usuario_id) {
        return new Response(
          JSON.stringify({
            agente: classificacao.agente,
            resposta_curta: "Gerar vídeo é só pra quem está logado — entra na sua conta e tenta de novo! 🎬",
            resposta_detalhada: "",
            ponto_de_vista: "",
            sugestoes: [],
            cards: [],
            fontes: [],
            origem: "video_requer_login",
          }),
          { headers: { ...CORS, "content-type": "application/json" } }
        );
      }
      const podeGerar = await verificarLimiteVideoDiario(usuario_id);
      if (!podeGerar) {
        return new Response(
          JSON.stringify({
            agente: classificacao.agente,
            resposta_curta: "Você já criou 5 vídeos hoje! ✨ Volta amanhã que eu crio mais.",
            resposta_detalhada: "",
            ponto_de_vista: "",
            sugestoes: [],
            cards: [],
            fontes: [],
            origem: "video_limite_diario",
          }),
          { headers: { ...CORS, "content-type": "application/json" } }
        );
      }
      const resultadoVideo = await gerarVideoSobDemanda(classificacao.prompt_video_en);
      if (resultadoVideo.url || resultadoVideo.slides?.length) {
        supabase.from("video_geracoes").insert({
          usuario_id,
          prompt: classificacao.prompt_video_en,
          agente: classificacao.agente,
          midia_url: resultadoVideo.url || resultadoVideo.slides?.[0] || null,
        }).then(() => {});
      }
      const sinteseVid = await sintetizarRespostaVideo(classificacao.agente, pergunta, resultadoVideo.url || (resultadoVideo.slides?.length ? "slides" : null), historicoValido);
      return new Response(
        JSON.stringify({
          agente: classificacao.agente,
          resposta_curta: sinteseVid.resposta_curta || "",
          resposta_detalhada: "",
          ponto_de_vista: "",
          sugestoes: sinteseVid.sugestoes || [],
          cards: [],
          fontes: [],
          video_gerado: resultadoVideo.url,
          video_slides: resultadoVideo.slides || null,
          origem: "video_gerado",
        }),
        { headers: { ...CORS, "content-type": "application/json" } }
      );
    }

    if (classificacao.quer_jogar && classificacao.prompt_jogo) {
      const resJogo = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gerar-jogo-ia`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")! },
        body: JSON.stringify({ prompt: classificacao.prompt_jogo }),
      }).then((r) => r.json()).catch((e) => { console.error("gerar-jogo-ia:", e); return null; });

      const urlJogo = resJogo?.ok ? resJogo.url : null;
      const nomeJogo = resJogo?.nome || classificacao.prompt_jogo;
      const chaveJogo = resJogo?.chave || null;
      const sinteseJogo = urlJogo
        ? `${AGENTES[classificacao.agente].emoji} Bora! Preparei "${nomeJogo}" pra você jogar bem ali embaixo. 🎮`
        : `${AGENTES[classificacao.agente].emoji} Não consegui montar esse jogo agora — tenta de novo em instantes?`;

      return new Response(
        JSON.stringify({
          agente: classificacao.agente,
          resposta_curta: sinteseJogo,
          resposta_detalhada: "",
          ponto_de_vista: "",
          sugestoes: urlJogo ? ["Joga outro jogo", "Cria um jogo diferente"] : [],
          cards: [],
          fontes: [],
          jogo_gerado: urlJogo,
          jogo_chave: urlJogo ? chaveJogo : null,
          jogo_nome: urlJogo ? nomeJogo : null,
          origem: urlJogo ? "jogo_gerado" : "jogo_falhou",
        }),
        { headers: { ...CORS, "content-type": "application/json" } }
      );
    }

    const queryNormalizada = classificacao.query_busca.trim().toLowerCase();
    if (!historicoValido && !classificacao.sobre_fizu && !anexo) {
      const { data: cacheHit } = await supabase
        .from("busca_cache")
        .select("*")
        .eq("query_normalizada", queryNormalizada)
        .gt("expira_em", new Date().toISOString())
        .maybeSingle();

      if (cacheHit) {
        return new Response(
          JSON.stringify({
            agente: cacheHit.agente,
            resposta_curta: cacheHit.resposta_curta,
            resposta_detalhada: cacheHit.resposta_detalhada || "",
            ponto_de_vista: cacheHit.ponto_de_vista,
            sugestoes: [],
            cards: cacheHit.cards_gerados,
            fontes: cacheHit.fontes,
            origem: "cache",
          }),
          { headers: { ...CORS, "content-type": "application/json" } }
        );
      }
    }

    const tarefas: Promise<any[]>[] = classificacao.sobre_fizu ? [] : [buscarNaWeb(classificacao.query_busca)];
    if (classificacao.precisa_youtube && !classificacao.sobre_fizu) tarefas.push(buscarYoutube(classificacao.query_busca));
    if (!classificacao.sobre_fizu) tarefas.push(buscarImagens(classificacao.query_busca));

    const resultadosPorFonte = await Promise.allSettled(tarefas);
    const resultadosBrutos = resultadosPorFonte
      .filter((r): r is PromiseFulfilledResult<any[]> => r.status === "fulfilled")
      .flatMap((r) => r.value);

    const fontes = extrairFontes(resultadosBrutos.filter((r) => r.link));

    let resumoPerfil: string | null = null;
    if (usuario_id) {
      const { data: perfil } = await supabase
        .from("perfil_usuario_unificado")
        .select("resumo_perfil")
        .eq("usuario_id", usuario_id)
        .maybeSingle();
      resumoPerfil = perfil?.resumo_perfil ?? null;
    }

    const sintese = await sintetizarCards(classificacao.agente, pergunta, resultadosBrutos, resumoPerfil, historicoValido, classificacao.sobre_fizu, anexo);

    if (classificacao.sobre_fizu) {
      sintese.cards = [{ tipo: "web", titulo: "Entenda o Fizu — a rede da verdade permanente", resumo: "O que você diz, permanece.", imagem: null, link: "https://fizu.com.br/sobre.html" }];
    }

    const temImagem = (sintese.cards || []).some((c: any) => c.imagem);
    if (!temImagem && !classificacao.sobre_fizu && (sintese.cards || []).length > 0) {
      try {
        const promptImg = `${pergunta}. ${sintese.resposta_curta || ""}`.substring(0, 300);
        const rImg = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/gerar-imagem-ia`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")! },
          body: JSON.stringify({ prompt: promptImg }),
        });
        const dImg = await rImg.json();
        if (dImg?.ok && dImg?.url && sintese.cards?.[0]) {
          sintese.cards[0].imagem = dImg.url;
        }
      } catch (e) {
        console.error("gerar-imagem-ia fallback:", e);
      }
    }

    // Só cacheia resposta de verdade — nunca a degradação de emergência.
    if (!historicoValido && !classificacao.sobre_fizu && !anexo && sintese.__motor !== "falhou" && sintese.resposta_curta) {
      supabase.from("busca_cache").insert({
        query_normalizada: queryNormalizada,
        agente: classificacao.agente,
        resultados_brutos: resultadosBrutos,
        cards_gerados: sintese.cards,
        resposta_curta: sintese.resposta_curta,
        resposta_detalhada: sintese.resposta_detalhada || "",
        ponto_de_vista: sintese.ponto_de_vista,
        fontes,
      }).then(() => {});
    }

    return new Response(
      JSON.stringify({
        agente: classificacao.agente,
        resposta_curta: sintese.resposta_curta,
        resposta_detalhada: sintese.resposta_detalhada || "",
        ponto_de_vista: sintese.ponto_de_vista,
        sugestoes: sintese.sugestoes || [],
        cards: sintese.cards,
        fontes,
        origem: classificacao.sobre_fizu ? "conhecimento_interno" : "busca_ao_vivo",
      }),
      { headers: { ...CORS, "content-type": "application/json" } }
    );
  } catch (err) {
    console.error("agente-router-busca v43:", err);
    return new Response(JSON.stringify({ erro: String(err) }), {
      status: 500,
      headers: { ...CORS, "content-type": "application/json" },
    });
  }
});
