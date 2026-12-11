# Contingência SIMIL (temporário)

Fichas contingenciais da Caixa preenchidas a partir do que o dashboard já produz para o SIMIL.

- `importador_core.js`: monta o projeto da ficha a partir da pasta da OS (`simil_vistoria.json`, `simil_decisao.json`, `simil_conferencia.md`, convocação, `04 - Produtos/valores_motor.json`, relatório estatístico `.rtf` e fotos).
- Escolha da ficha: atividade B437/B438 → `LAI_ConstrIndiv_contigencia.html`; casa e afins → `Laudo_SIMIL_Unidade_Isolada_Construcao_Contingencia.html`; apartamento, sala e afins → `Laudo_unidade_predio_Contingencia.html`.
- No dashboard: detalhe da OS → **Contingência SIMIL → Ficha contingência**. Abre a ficha já preenchida e grava `contingencia_<ficha>.json` em `04 - Produtos`.
- Sem dashboard: abrir `Importar_SIMIL_Contingencia.html`, escolher a pasta da OS e abrir o `.json` gerado na ficha ("Importar Laudo"; no LAI, "Abrir projeto").
- Para desligar: `CONTINGENCIA_ATIVA=false` no `index.html`.

Nenhum dado de OS fica no repositório: tudo é lido do Drive no navegador.
