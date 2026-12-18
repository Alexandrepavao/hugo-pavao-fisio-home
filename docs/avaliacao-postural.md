# HP Avaliação Postural

> Estado em 04/12/2026: **somente Dev**. Migration `20261202000158_avaliacao_postural.sql` aplicada no Dev; nada em produção.

## O que faz
- **Fisioterapeuta** (Ficha do paciente › **Postura**, `/fisio/pacientes?pessoa=…&aba=postura`): várias avaliações ao longo do tempo; 4 vistas (anterior, posterior, lateral D e E); ângulo de 3 pontos e inclinação de reta (referência horizontal ou vertical); achados por vista; padronização da foto, resumo ao paciente e anotação interna; finalizar → publicar → retirar; comparação antes/depois; relatório em PDF (impressão do navegador).
- **Paciente** (`/paciente/evolucao`): “Minha avaliação postural” aparece só quando há avaliação publicada.

## Caminho do dado e privacidade
- Lê e escreve: só quem tem o papel `physio` **e** vínculo assistencial ativo (`private.require_care`). Gestão, comercial e financeiro não leem.
- Tabelas `posture_*` sem acesso direto: tudo por função. Cada abertura grava em `clinical_access_log` (escopo `postura`).
- Foto nova exige o consentimento `imagem_video` concedido pelo paciente (ou responsável) em “Mais › Consentimentos”. Revogado: fotos novas são bloqueadas; as existentes continuam no prontuário.
- O navegador reduz a foto (lado maior até 1600 px) e regrava em JPEG, o que remove EXIF e GPS. Bucket privado `posture-private` (JPEG, até 5 MB), caminho `{id da foto}/foto.jpg`, sem política de update nem delete; link assinado de 2 minutos.
- Paciente vê **só a versão publicada**: fotos marcadas para ele, resumo e, se liberadas, as marcas. Achados, padronização e anotação interna nunca saem.
- **Nenhuma IA nesta versão**; nada é enviado a serviço externo.

## Medidas
O ângulo é calculado no banco, em pixels, a partir dos pontos marcados. Não há calibração em centímetros nem valor de referência: o sistema não diz o que é normal.

## Testes
- SQL: `supabase/tests/novos/N24_avaliacao_postural.sql` (55 itens).
- Unitários: `src/postura/model.test.ts`.
- E2E: `e2e/novos/N54-avaliacao-postural.spec.ts` (paciente fictício “Paciente QA Portal”, imagens geradas por código). Cada execução deixa avaliações de teste no Dev.

## Para publicar
O `migrar-producao` vai marcar a 158 como “contém DROP/TRUNCATE/DELETE” por causa dos `delete from` **dentro** das funções que regravam marcas e achados; a migration não apaga dado existente. Mesmo assim exige confirmação do responsável (`--aceito-destrutivo`).

## Pendências (decisão ou revisão de quem opera)
- Revisão jurídica da minuta do consentimento `imagem_video`; regra para excluir foto a pedido do titular e prazo de guarda.
- Revisão clínica dos textos de tela e do relatório.
- Lista oficial de achados: o catálogo nasce vazio e ainda não tem tela de cadastro (existem as funções `posture_catalog_list/save`).
- Paciente sem acesso ao aplicativo não consegue consentir, logo não há foto para ele.
- IA (futuro): exige consentimento próprio, contrato com o provedor, registro de cada envio e sugestão sempre como rascunho revisado pelo fisioterapeuta.
- Não testado: câmera de celular real (inclusive HEIC e orientação) e a caixa de impressão em Safari/iOS.
