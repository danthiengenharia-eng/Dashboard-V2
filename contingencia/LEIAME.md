# Contingência SIMIL (temporário)

Fichas contingenciais da Caixa preenchidas a partir do que o dashboard já produz para o SIMIL.

- `importador_core.js`: monta o projeto da ficha com as mesmas regras dos agentes (porte de `simil/etapa3.py` e das regras da etapa 1 de `simil/mapear_simil.py`). Lê da pasta da OS: `simil_vistoria.json`, `simil_decisao.json` (valor adotado e desconto), `simil_conferencia.md`, convocação, `04 - Produtos/Resumo.rtf` e `Relatório_<OS>.rtf` do SisDEA e fotos. `valores_motor.json` não é usado (é só prévia). Sem o `Resumo.rtf`, valores ficam em branco.
- Cadastro, matrícula, áreas averbadas e região vêm do que os agentes já gravaram em `simil/saida/S<nº>/` (`payload_etapa1_*.json`, `regiao_sugerida.json`): no importador offline, escolha também essa pasta; no dashboard, rode antes `python3 exportar_agentes.py <pasta da OS ou do mês>`, que só lê a pasta dos agentes e grava `04 - Produtos/contingencia_agentes.json`.
- Escolha da ficha: atividade B437/B438 → `LAI_ConstrIndiv_contigencia.html`; casa e afins → `Laudo_SIMIL_Unidade_Isolada_Construcao_Contingencia.html`; apartamento, sala e afins → `Laudo_unidade_predio_Contingencia.html`.
- No dashboard: detalhe da OS → **Contingência SIMIL → Ficha contingência**. Abre a ficha já preenchida e grava `contingencia_<ficha>.json` em `04 - Produtos`.
- Sem dashboard: abrir `Importar_SIMIL_Contingencia.html`, escolher a pasta da OS e abrir o `.json` gerado na ficha ("Importar Laudo"; no LAI, "Abrir projeto").
- Adjudicadas (produto 0174/0015): `laudo_anterior.js` lê o laudo anterior (qualquer PDF de `02 - Documentos` que seja um Laudo de Avaliação do SIMIL; o termo de ausência do SIOPI não conta), compara com a matrícula lida pelos agentes (`simil_conferencia.md`: nº da matrícula, endereço, unidade, área da unidade até 5%) e, se for compatível, o formulário de vistoria já abre preenchido. Por cima do laudo valem as regras de adjudicada (vistoria somente externa, ocupação não constatada, pisos e paredes molhadas "Outros", estabilidade e habitabilidade "Não Possui, Vide Inf.", mercado sem destaque, conservação regular); áreas de terreno vêm da matrícula quando ela traz. Incompatível ou sem laudo: o formulário mostra o motivo e é preenchido como sempre (há o botão "Preencher pelo laudo mesmo assim").
- Para desligar: `CONTINGENCIA_ATIVA=false` no `index.html`.

Nenhum dado de OS fica no repositório: tudo é lido do Drive no navegador.
