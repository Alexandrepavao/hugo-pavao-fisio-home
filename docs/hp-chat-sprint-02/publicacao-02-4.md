# HP Chat · Sprint 02.4 — Multimídia (publicação e rollback)

Branch `development/hp-chat-sprint-02-4` (base = `main` em `31928ed`, com a 02.3 em produção). **Aguardando aprovação do responsável para publicar** (nada disto está em produção).

## O que muda para a equipe
- **Enviar arquivo:** clipe 📎 no compositor (também cola imagem com Ctrl+V). O arquivo aparece numa **pré-visualização** antes de sair; o texto digitado vira a **legenda** (imagem, vídeo e documento; áudio não leva legenda). Tipos: imagem JPG/PNG, vídeo MP4/3GP, áudio MP3/M4A/AAC/OGG/AMR, documento PDF/Word/Excel/PowerPoint/TXT.
- **Mensagem de voz:** microfone 🎤 grava, mostra o tempo, permite **ouvir antes de enviar** e descartar. Grava só em formato que o WhatsApp aceita (OGG/Opus ou MP4/AAC); se o navegador não souber, o botão não aparece e a tela explica (o padrão do Chrome, WebM, a Meta recusa).
- **Receber arquivo:** o aviso da Meta registra o arquivo (tipo, nome, tamanho, legenda); o servidor baixa e guarda no **armazenamento privado**. Na conversa: imagem com ampliação, vídeo e áudio com player, documento em cartão (nome, tipo, tamanho) com **Abrir** (PDF) e **Baixar**. Enquanto baixa, aparece "Baixando…" e muda sozinho (tempo real).
- **Limite de 20 MB por arquivo**, sempre respeitando o limite menor da API oficial por tipo (imagem 5 MB, vídeo/áudio 16 MB). Arquivo recebido acima do limite: **só registra** o recebimento (tipo, nome, tamanho), não baixa, avisa o atendente e oferece uma **resposta pronta** pedindo arquivo menor. Não há "Abra no WhatsApp".
- **Falhas de download:** mostra o motivo e o botão **Tentar de novo** (o servidor já tenta 2 vezes na hora; depois, só manualmente).
- **Consumo de armazenamento (administrador):** cartão em *HP Chat* (uso, por tipo, limite do plano) e faixa de alerta na conversa em **70 %, 85 % e 95 %**; a 100 % novos arquivos são recusados com aviso. **Nenhum plano é contratado automaticamente.**
- **Retenção:** política de **90 dias preparada**, mas a **exclusão automática está DESLIGADA** (o banco proíbe ligar: `CHECK media_auto_delete = false`). Nenhuma rotina apaga arquivo. Ligar exigirá nova migration e autorização expressa.

## Banco (migration 257, aditiva)
- Tabelas `chat_settings` (limites por organização) e `chat_media` (metadados; RLS: só quem lê conversas do CRM na unidade; escrita só por função). Bucket **privado** `chat-media` (limite 20 MB) com regras de leitura por conversa e de envio só do autor, com o arquivo reservado.
- Funções novas: `chat_media_begin` (reserva e valida tipo, tamanho e cota) → upload → `chat_media_complete` (lê o tamanho REAL do armazenamento) → `chat_send_prepare_media` (mesmas travas do texto: assumir, janela de 24 h, descadastro, HP Chat liberado, duplo clique); `chat_media_retry`; `chat_storage_overview`/`chat_storage_set_limit` (administrador); `chat_media_pending`/`chat_media_mark`/`chat_media_quota_ok` (só a função do servidor, `service_role`).
- Redefine `private.chat_apply_message` (webhook): registra o arquivo recebido e usa a legenda como texto. Tudo o mais do recebimento (conversa, pessoa, reabertura, fila) segue igual.
- `chat_media` entra no Realtime. Sem `DROP`/`DELETE`/`TRUNCATE`; nenhum dado existente é alterado.

## Função `hp-chat` (Edge Function — precisa ser publicada junto)
- `graph.ts`: rota de upload (`POST /{número}/media`) e download de arquivo da Meta, só `https` e só domínios da Meta (`fbsbx.com`, `whatsapp.net`, `fbcdn.net`, `facebook.com`), sem seguir redirecionamento para fora; leitura em pedaços com corte no limite; token só no cabeçalho.
- `handler.ts`: `/send` aceita `kind: "media"` (lê do armazenamento, sobe para a Meta, só então envia a mensagem — que **nunca é repetida**); `/media/retry`; o webhook processa os arquivos pendentes depois de gravar o aviso (cada arquivo falha sozinho; nunca derruba o webhook). Só guarda tipos seguros (nada de html, svg, zip, executável).
- Publicação: `node supabase/tools/chat-publicar-funcao.mjs --producao` **somente após aprovação**, backup e migration. Já publicada e testada (boot, webhook, 401 sem login) no **Dev**.

## Conferências
- SQL `N69` 64/64 (limites, tipos, reserva/confirmação/preparo, duplicado, janela fechada, recebimento idempotente, fila de download, quem vê o quê, consumo 70/85/95/cheio sem apagar nada, exclusão automática impossível). Regressão SQL N57 88/88, N64 23/23, N66 23/23, N67 58/58, N68 7/7, S19 97/97.
- Vitest da função (`hp-chat.novo.test.ts`, 50 testes: leitura do aviso com arquivo, endereços permitidos, upload/download, limite, redirecionamento, envio de arquivo, falha de upload sem envio, duplicado, processamento de pendentes) e da tela (`media.novo.test.ts`).
- E2E `N69` 9/9 contra o Dev real (banco e armazenamento reais; só a chamada à Meta é simulada): imagem com legenda e pré-visualização, armazenamento privado e endereço assinado, quem não é do CRM sem acesso, PDF baixado byte a byte, recusas (tipo, 5 MB, 20 MB), gravação de voz, estados de arquivo recebido (baixando, grande demais com resposta pronta, falha com "tentar de novo", tipo não exibido) mudando sozinhos, cartão de consumo com exclusão desligada, alerta em 85 %.
- **Não testado em produção real:** envio e recebimento de arquivo pela Meta de verdade (exigem o número oficial; a homologação será feita só no número de teste do administrador, após a aprovação); comportamento do áudio gravado no navegador ao chegar no WhatsApp do contato (formato MP4/AAC chega como áudio comum; mensagem de voz "de microfone" só é garantida com OGG/Opus, que o navegador pode não gerar); limite real de memória da função com arquivos de 20 MB.

## Plano de publicação (após aprovação)
1. Backup atualizado da produção. 2. Migration 257. 3. Merge da PR. 4. Deploy do frontend (main). 5. Publicar a função `hp-chat` (`--producao`). 6. Homologar no número do administrador: enviar imagem, PDF e áudio; receber um arquivo e conferir; ver o cartão de consumo.

## Rollback
- **Frontend:** *Publish deploy* no deploy anterior (o da 02.3). **Função:** republicar a versão anterior do `hp-chat` (do Git, commit `31928ed`).
- **Banco, passo 1 (sem apagar nada):** [`rollback-257.sql`](rollback-257.sql) devolve `chat_apply_message` à definição de produção (hash conferido no Dev: igual ao da produção). Tabelas, bucket e arquivos ficam.
- **Banco, passo 2 (destrutivo, só com autorização expressa):** comentado no mesmo arquivo; exporte os arquivos antes.
