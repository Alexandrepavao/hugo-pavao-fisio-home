# HP Chat · Sprint 02.4 — Multimídia (publicação e rollback)

**Em produção desde 18/12/2026 (UTC)**, autorizada pelo responsável em 17/12/2026 (noite). PR #78 (merge `21e3a0f`) + PR #79 (merge `bd85044`, uma operação pesada de arquivo por vez na função). Homologação abaixo.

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

## Plano de publicação (executado)
1. Backup atualizado da produção. 2. Migration 257. 3. Merge da PR. 4. Deploy do frontend (main). 5. Publicar a função `hp-chat` (`--producao`). 6. Homologar no número do administrador: enviar imagem, PDF e áudio; receber um arquivo e conferir; ver o cartão de consumo.

## Rollback
- **Frontend:** *Publish deploy* no deploy anterior (o da 02.3). **Função:** republicar a versão anterior do `hp-chat` (do Git, commit `31928ed`).
- **Banco, passo 1 (sem apagar nada):** [`rollback-257.sql`](rollback-257.sql) devolve `chat_apply_message` à definição de produção (hash conferido no Dev: igual ao da produção). Tabelas, bucket e arquivos ficam.
- **Banco, passo 2 (destrutivo, só com autorização expressa):** comentado no mesmo arquivo; exporte os arquivos antes.

## Publicação (executada)
- Backup `D:\Claude\backups-hp-group\2026-12-18-01-47-producao-core` → migration 257 (produção: 168 migrations) → merge #78 → deploy `6b2491572b1e9eb19f22a0ca` → função `hp-chat` v9. Depois a PR #79: deploy `6b2497699b4b2ae7112b0e78` e função v10 (`version.json` = `bd850447c380`).
- Bucket `chat-media` privado, 20 MB; políticas idênticas às do Dev (mesmo hash); `media_auto_delete = false`; dados intactos.

## Validações exigidas pelo responsável
| # | Exigência | Resultado |
|---|---|---|
| 1 | Memória com 20 MB e envios simultâneos | Teste `hp-chat-memoria.novo.test.ts` (Node, não Deno): 4 envios simultâneos de 20 MB = 4 uploads ao mesmo tempo, pico 444 MB (sem gc) → corrigido (PR #79): fila de uma vaga por instância; pico com gc 164 MB (envio, inclui cópias do mock) e 67 MB (recebimento), 1 operação por vez. **Real em produção:** documento de 19,2 MB enviado ao número de teste, aceito pela Meta, função não caiu. Limite: medida de laboratório em Node; o teto real do Edge Runtime (256 MB) não foi medido por instrumentação. Envios simultâneos reais de 2 pessoas não foram feitos (só um administrador logado). |
| 2 | Isolamento entre usuários, unidades e organizações | SQL N70 25/25 no Dev (unidade A × B, outra organização, fisioterapeuta, sem papel, sem login; gravação só no caminho reservado; sem política de apagar/alterar objeto). Políticas de produção com hash idêntico ao do Dev. |
| 3 | Expiração dos links | Storage real do Dev: link de 4 s entrega o arquivo e, depois de expirar, é recusado; token adulterado e token de outro caminho recusados; sem link, URL pública e chave anônima recusadas. O app usa links de 300 s. |
| 4 | Envio real pela API oficial | Produção, número de teste do administrador, arquivos fictícios: imagem JPG, PDF, vídeo MP4 e áudio OGG/Opus enviados e marcados "lida" pela Meta; documento de 19,2 MB aceito. **Recebimento real: depende de o responsável enviar os arquivos do celular (pendente).** |
| 5 | Gravação e reprodução de áudio | Desktop (Edge, microfone simulado) e MediaRecorder cobertos no E2E N69. **Celular real: pendente** (precisa de aparelho). |
| 6 | 02.3 em produção (notificações, reconexão, tempo real) | Parcial: tela de produção abre com "Ao vivo", mensagens enviadas aparecem sem recarregar. **Mensagem recebida em tempo real, notificação externa genérica e reconexão: pendentes** (precisam do celular do responsável e de queda de rede real). |
| 7 | Rollback | Frontend: *Publish deploy* em `6b247dce8567ba0dec5cb969` (02.3) ou `6b2491572b1e9eb19f22a0ca` (02.4 sem a fila). Função: republicar do Git o commit anterior (`31928ed` = sem multimídia; `21e3a0f` = 02.4 sem a fila) com `chat-publicar-funcao.mjs --producao`. Banco: `rollback-257.sql` (passo 1 validado no Dev). Backup acima. |
