# Biblioteca de criativos — estados validados e roteiro de homologação controlada

Migration **277** · Dev/preview · **nenhuma sincronização real com a Meta nesta rodada** (`MKT_SYNC_CREATIVES` segue desligada).

## Estados e como a tela os diz
| Situação | O que aparece |
|---|---|
| Imagem | miniatura; selo "Imagem" |
| Vídeo sem miniatura | quadro "Vídeo sem miniatura" (referência do vídeo guardada) |
| Sem mídia | quadro "Sem mídia disponível" |
| Referência expirada | o endereço assinado da Meta traz a validade em `oe=<hex>`; vencida (ou imagem que falhou ao carregar) → quadro **"Referência expirada"** até a próxima sincronização. Sem o parâmetro **não** se afirma que expirou |
| Detalhes não importados | "Não sincronizado" (o desempenho continua válido) |
| Anúncio sem criativo | "Sem criativo" (linha própria; nunca some) |
| Pausado / inativo | selo **Pausado**/**Inativo** calculado pelos anúncios do criativo (`ativo` se algum roda; `pausado` se todos pausados, inclusive por campanha pausada); aparece na grade, tabela, detalhe e comparação |
| Usado em várias campanhas | **uma linha só**, "2 anúncios · 2 campanhas", verba somada **uma vez** (conferido: soma das linhas = soma dos anúncios) |
| Sem investimento / sem conversões | "sem dados" (nulo, nunca zero inventado); CAC e ROAS "—" |
| Comparar quatro | máximo 4 (o quinto fica bloqueado); linhas "Entrega" e "Mídia" na comparação |
| Sem permissão da Meta | faixa "A Meta não permitiu ler os criativos" com a mensagem da última coleta (`criativos: …`); investimento e resultado seguem válidos. Estados de acesso: `ok`, `nao_sincronizado`, `sem_permissao`, `falha` (a coleta **mais recente** decide) |

## Testes
SQL `N97_biz_s3_criativos_estados` 17/17 · SQL `N91` 32/32 · Vitest `creativeState.novo` 3/3 · E2E `N99-criativos-estados` 5/5 (conta fictícia "Demo N99", removida no fim; imagens servidas pelo próprio teste) · capturas `img-04-estabilizacao/05…08`.

## Roteiro de homologação controlada PÓS-publicação (somente com autorização; leitura)
1. Conferir que a conexão Meta de produção tem permissão **somente leitura** de anúncios (a mesma já usada na sincronização de métricas). Não pedir permissão de escrita.
2. Com autorização, ligar `MKT_SYNC_CREATIVES` **só na função `marketing-ads`** e rodar **uma** sincronização manual de **uma conta**.
3. Conferir em `mkt_sync_runs`: sem erro `criativos:`; `meta_access.state = ok`. Se vier `sem_permissao`, **parar**, manter desligada e registrar a mensagem.
4. Abrir a biblioteca: amostrar 5 criativos (imagem, vídeo, pausado, vários anúncios, sem miniatura) e comparar com o Gerenciador de Anúncios (somente leitura): nome, formato, texto, botão e status.
5. Conferir que a soma de investimento da biblioteca = soma de anúncios do mesmo período (indicador já testado: N97 CRI-05).
6. Reverter, se preciso: desligar `MKT_SYNC_CREATIVES` (nada é apagado); rollback destrutivo só com backup (`rollback-destrutivo-277.sql`, depois `-274.sql`).
7. Nenhum dado de paciente vai à Meta; a Conversions API continua desativada.
