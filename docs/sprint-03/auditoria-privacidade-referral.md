# Auditoria de privacidade do `referral` (Click-to-WhatsApp)

Caminho completo auditado: **Meta → webhook `hp-chat` → fila `chat_events` → `chat_apply_message` → `biz_ctwa_capture` → tabelas definitivas** (`chat_conversation_origin`, `mkt_touches`) → logs e mensagens de erro.

## O que a auditoria encontrou (antes)
| # | Achado | Gravidade |
|---|---|---|
| 1 | `referralOf` incluía `source_id`, `headline` e `source_url` no evento **mesmo com a captura desligada**; só o identificador de clique tinha chave de servidor. | alta |
| 2 | A fila `chat_events` guardava o `referral` **para qualquer organização**, independente da configuração dela (a configuração só era lida na hora de processar). | alta |
| 3 | A URL do anúncio ia inteira para a fila (credenciais, fragmento, `fbclid` e outros parâmetros). | média |
| 4 | O aviso de falha da captura no log do banco repetia `sqlerrm` (pode conter trecho do conteúdo). | média |
| 5 | O log do webhook repetia o texto do erro (que poderia carregar trecho do payload). | média |
| ✔ | A fila apagava o conteúdo ao terminar (`payload = null`); as tabelas definitivas já guardavam só campos permitidos; o identificador de clique nunca ia ao HP Growth. | — |

## Correção (migration 273 + função `hp-chat`)
Duas permissões **distintas**, ambas desligadas por padrão:

| Camada | Captura geral da origem | Identificador individual de clique (`ctwa_clid`) |
|---|---|---|
| Servidor (`hp-chat`) | `CHAT_CAPTURE_CTWA_ORIGIN=1` | `CHAT_CAPTURE_CTWA_CLID=1` **e** a origem ligada (sozinho não faz nada) |
| Banco, ao enfileirar (`chat_events_enqueue`) | `biz_commercial_settings.ctwa_origin_enabled` da **organização**; desligado → o `referral` é descartado **antes** de entrar na fila | `ctwa_click_id_enabled` **e** validação jurídica registrada |
| Banco, ao gravar (`biz_ctwa_capture`) | mesma conferência (defesa em profundidade) | mesma conferência |

- **Campos permitidos** (nada além): tipo e id da origem, título (≤150, sem controles) e endereço **reduzido** (sem credenciais, fragmento nem parâmetros que não sejam `utm_*`; `fbclid`, tokens e e-mails caem). Nunca o texto, a imagem ou o vídeo do anúncio.
- **Logs:** o webhook registra só o **nome da rotina** que falhou; o banco registra só o **código** (`sqlstate`) da falha da captura.
- **Retenção:** continua apagando o conteúdo da fila ao terminar o processamento (14 dias no máximo, se falhar).

## Combinações testadas
| Servidor origem | Servidor clid | Org. origem | Org. clid + jurídico | Referral na fila | clid na fila | Origem persistida | clid persistido |
|---|---|---|---|---|---|---|---|
| desl. | desl. | — | — | não | não | não | não |
| desl. | **lig.** | — | — | não | não | não | não |
| lig. | desl. | desl. | — | **não** (banco descarta) | não | não | não |
| lig. | desl. | lig. | desl. | sim, reduzido | não | sim | não |
| lig. | lig. | lig. | desl./sem jurídico | sim | **não** | sim | não |
| lig. | lig. | lig. | lig. | sim | sim | sim | sim (só na tabela de origem) |
| (outra org. com captura desligada, mesma mensagem) | | desl. | | não | não | não | não |

Testes: Vitest `hp-chat-origem.novo.test.ts` (16: parser, 4 combinações do servidor, webhook por variável, log sem conteúdo) e SQL `N90_biz_s3_privacidade_referral.sql` (24: fila, tabelas, retenção, logs, permissões, isolamento) + N82 (29, regressão).

## Para ligar em produção (decisão futura, não feita)
1. Teste com anúncio real de teste no Dev. 2. Configurar `CHAT_CAPTURE_CTWA_ORIGIN=1` no segredo da função. 3. Ligar a captura na tela de Configurações da Central. 4. O identificador de clique só depois de parecer jurídico registrado na própria tela **e** `CHAT_CAPTURE_CTWA_CLID=1`.
