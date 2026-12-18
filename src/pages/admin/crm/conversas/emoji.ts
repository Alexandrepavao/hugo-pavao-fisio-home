/** Emojis do seletor do HP Chat: lista própria (sem biblioteca nem serviço externo). Cada item: emoji + palavras de busca em português. */
export interface EmojiItem { e: string; k: string }
export interface EmojiGroup { id: string; label: string; icon: string; items: EmojiItem[] }

const P = (s: string): EmojiItem[] => s.trim().split("\n").map((l) => { const i = l.indexOf(" "); return { e: l.slice(0, i), k: l.slice(i + 1) }; });

export const EMOJI_GROUPS: EmojiGroup[] = [
  { id: "rostos", label: "Rostos", icon: "😀", items: P(`
😀 sorriso feliz alegre
😃 sorriso feliz grande
😄 sorriso olhos felizes
😁 sorriso dentes animado
😊 sorriso simpatico carinho agradavel
🙂 sorriso leve
🙃 de cabeca para baixo brincadeira
😉 piscadinha
😍 apaixonado olhos de coracao amei
🥰 carinho apaixonado coracoes
😘 beijo
😋 gostoso delicia
😎 oculos legal tranquilo
🤩 uau impressionado estrela
🥳 festa comemorando parabens
🤗 abraco acolhedor
🤔 pensando duvida
🤨 desconfiado
😐 neutro serio
😴 sono dormindo cansado
😌 aliviado tranquilo
😅 suor aliviado nervoso
😂 risada chorando de rir
🤣 gargalhada
😭 chorando muito triste
😢 choro triste lagrima
😔 pensativo desanimado
😟 preocupado
😕 confuso
😮 surpreso espanto
😲 chocado
😳 envergonhado vermelho
🥺 por favor pedindo
😤 irritado determinado
😠 bravo raiva
😡 muito bravo
🤒 doente febre termometro
🤕 machucado curativo dor lesao
😷 mascara saude
🤧 espirro gripe
🥵 calor
🥶 frio
😇 anjo inocente
🤝 aperto de mao acordo parceria
`) },
  { id: "gestos", label: "Gestos", icon: "👍", items: P(`
👍 joinha positivo ok certo
👎 negativo nao
👌 ok perfeito
✌️ paz vitoria
🤞 dedos cruzados sorte
🤟 amo voce
🤙 me ligue
👏 palmas parabens aplausos
🙌 maos para cima celebracao
🙏 obrigado por favor oracao gratidao
💪 forca musculo exercicio treino
🦾 braco forte
🦵 perna joelho fisioterapia
🦶 pe
🦴 osso
🧠 cerebro mente
🫀 coracao orgao
🫁 pulmao respiracao
🦷 dente
👀 olhos olhando
👋 tchau ola aceno
🤚 mao parar
✋ pare mao
👉 apontando direita
👈 apontando esquerda
👆 apontando cima
👇 apontando baixo
☝️ um atencao
✍️ escrevendo assinar
🤲 maos juntas receber
`) },
  { id: "coracoes", label: "Corações e símbolos", icon: "❤️", items: P(`
❤️ coracao amor vermelho
🧡 coracao laranja
💛 coracao amarelo
💚 coracao verde
💙 coracao azul
💜 coracao roxo
🤍 coracao branco
🖤 coracao preto
💕 dois coracoes
💖 coracao brilhante
💗 coracao crescendo
💯 cem perfeito nota maxima
✨ brilho estrelas magico
⭐ estrela
🌟 estrela brilhante
🔥 fogo quente sucesso
💥 explosao
💫 tontura estrela
✅ feito confirmado certo ok
❌ errado cancelado
⚠️ atencao cuidado aviso
❗ importante exclamacao
❓ duvida pergunta
ℹ️ informacao
➕ mais
➖ menos
➡️ seta direita
⬅️ seta esquerda
⬆️ seta cima
⬇️ seta baixo
🔔 sino lembrete notificacao
🔕 sem som
🔒 cadeado privado
🔓 aberto
♻️ reciclar
🆗 ok
🆕 novo
🔝 topo
`) },
  { id: "saude", label: "Saúde e rotina", icon: "🩺", items: P(`
🩺 estetoscopio consulta medico
💊 remedio comprimido medicamento
💉 injecao vacina
🩹 curativo bandagem
🩼 muleta
🦽 cadeira de rodas
🏥 hospital clinica
🚑 ambulancia
🧘 meditacao yoga relaxar alongamento
🧘‍♀️ yoga mulher alongamento relaxar
🏃 correndo corrida
🏃‍♀️ correndo mulher
🚶 caminhando
🚴 bicicleta
🏋️ academia treino peso
🤸 ginastica
⛹️ basquete
🏊 natacao
🧎 ajoelhado
🛌 cama descanso repouso
💆 massagem
💆‍♀️ massagem mulher relaxar
🧴 creme gel hidratante
🌡️ termometro febre
⏰ despertador horario
⏱️ cronometro
🕐 uma hora
🕑 duas horas
🕒 tres horas
🕓 quatro horas
🕔 cinco horas
🕕 seis horas
🕖 sete horas
🕗 oito horas
🕘 nove horas
🕙 dez horas
💧 agua gota hidratacao
🥗 salada alimentacao saudavel
🍎 maca fruta
🥦 brocolis
🍌 banana
☕ cafe
`) },
  { id: "agenda", label: "Agenda e trabalho", icon: "📅", items: P(`
📅 calendario agenda data
🗓️ calendario agenda
📆 calendario dia
📍 local endereco mapa
🗺️ mapa
🚗 carro estacionamento
🚌 onibus
🚇 metro
📞 telefone ligar
📱 celular
💬 conversa mensagem balao
💭 pensamento
✉️ carta email
📧 email
📎 anexo clipe
📄 documento pagina
📋 prancheta lista ficha
📝 anotacao escrever
📑 documentos
📊 grafico resultados
📈 grafico subindo evolucao melhora
📉 grafico caindo
💳 cartao pagamento
💰 dinheiro pagamento
🧾 recibo nota comprovante
🔑 chave
🏠 casa domiciliar atendimento
🏢 predio empresa
🏷️ etiqueta preco
🎁 presente
🎉 festa parabens comemoracao
🎈 balao
🎓 formatura curso
📚 livros estudo
📖 livro
💡 ideia dica
🔍 buscar lupa
🔗 link
📷 foto camera
🎥 video camera
🎧 audio fone
🎤 microfone
`) },
  { id: "natureza", label: "Natureza", icon: "🌿", items: P(`
☀️ sol dia bom
🌤️ sol com nuvens
⛅ nublado
🌧️ chuva
⛈️ tempestade
🌈 arco iris
❄️ neve frio
🌙 lua noite boa noite
🌻 girassol flor
🌹 rosa flor
🌷 tulipa flor
🌸 flor de cerejeira
🌿 folha planta natureza
🍀 trevo sorte
🌱 broto crescimento
🌳 arvore
🌴 palmeira
🌊 onda mar
🐶 cachorro
🐱 gato
🐦 passaro
🦋 borboleta
🐝 abelha
🐢 tartaruga
`) },
];

const fold = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ALL: EmojiItem[] = (() => { const seen = new Set<string>(); const out: EmojiItem[] = []; for (const g of EMOJI_GROUPS) for (const i of g.items) if (!seen.has(i.e)) { seen.add(i.e); out.push(i); } return out; })();

/** Busca por palavra em português (sem acento). Mínimo de uma letra; todas as palavras digitadas precisam aparecer. */
export const searchEmoji = (q: string, max = 60): EmojiItem[] => {
  const words = fold(q).split(/\s+/).filter(Boolean); if (!words.length) return [];
  return ALL.filter((i) => { const k = fold(i.k); return words.every((w) => k.includes(w)); }).slice(0, max);
};

const RECENT_KEY = "hp-chat-emoji-recentes";
export const loadRecent = (): string[] => { try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]") as unknown; return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 16) : []; } catch { return []; } };
export const pushRecent = (e: string) => { try { const next = [e, ...loadRecent().filter((x) => x !== e)].slice(0, 16); localStorage.setItem(RECENT_KEY, JSON.stringify(next)); return next; } catch { return [e]; } };

/** Insere o texto na posição do cursor (ou troca a seleção) e devolve o novo texto e cursor. */
export const insertAt = (text: string, start: number, end: number, ins: string) => ({ text: text.slice(0, start) + ins + text.slice(end), caret: start + ins.length });
