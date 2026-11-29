# Contexto do projeto (decisões já tomadas)

Resumo da conversa de planejamento, para qualquer sessão ou pessoa retomar sem perder o fio.

## Objetivo
Automatizar o ciclo das demandas da CEF: ler e-mails, atualizar o dashboard, conferir com o SIOPI,
preencher o SIMIL e, depois, gerar modelos SisDEA. O dashboard (index.html) será reformulado por último.

## Arquitetura
- Dashboard = planilha Google (1 linha por OS) + pastas no Drive (`Laudos/<mês>/<item>-<OS>`, 4 subpastas).
- Agentes rodam em máquina local sempre ligada (hoje o PC Windows; depois um Mac Mini) e conversam com o
  dashboard por arquivos/planilha. O PC do SIMIL/SisDEA fica em `D:\Gerador de modelo sisDEA`.
- SIMIL já funciona assim: dashboard grava `simil_pedido_*.json` na pasta da OS, o agente local executa e
  grava `simil_status.json`. O SisDEA seguirá o mesmo modelo (`sisdea_pedido_*.json`).
- Configuração do dashboard (atividades, municípios, polos, colunas) hoje fica no localStorage do navegador:
  precisa ser exportada para o agente.

## Agente de e-mail (a cada 5 minutos, IMAP da Hostgator, usuário e senha)
| E-mail | Assunto | Ação | Pasta IMAP |
|---|---|---|---|
| Nova demanda | `Convocação de Ordem da Serviço <OS>` (+ .txt) | cria OS, pastas, sobe o .txt | Ordem de Serviço |
| Conclusão | `Conclusão da Ordem de Serviço <OS>` | status Concluída; confere valores efetivos | Conclusão OS |
| Cancelamento | `Cancelamento da Ordem Serviço <OS>` | status Cancelada (avisa se já havia serviço feito) | Cancelamento OS |
| Revisão | `Solicitação de revisão do valor de avaliação` (OS só no corpo) | status "Em revisão", prazo 6 dias corridos | A DEFINIR (sugestão: Revisão OS) |
| PEPT | `Resolução do PEPT da OS` (OS só no corpo) | sinaliza resposta da PEPT | Pendências PEPT |

- O e-mail só é movido depois de confirmar que a planilha e as pastas foram atualizadas.
- Remetente varia (cada agência/unidade tem a sua caixa, ou correspondente bancário): aceitar qualquer
  `@caixa.gov.br` e classificar pelo assunto. O que vale é o conteúdo do e-mail e do anexo.
- Qualquer dúvida (tipo, OS ausente ou divergente): não altera nada e avisa.
- Acentos chegam corrompidos em alguns e-mails (mojibake): tratado em `agente_email/texto.py`.

## Conferência com o SIOPI
Todo dia às 23:55: o agente que já busca no SIOPI compara as demandas de lá com a planilha e gera relatório
de divergências (sem corrigir sozinho). Login por usuário e senha; sessão ~1 h; se o site estiver fora,
3 tentativas com 10 min de intervalo e depois repete de manhã.

## Notificações e app
iPhone: aviso via ntfy (ou Telegram) e evento no Google Agenda/Calendário. PWA instalável só depois da
reformulação visual.

## Deslocamento especial
O agente compara o valor de deslocamento do .txt (e do SIOPI, quando houver) com a configuração do município:
igual ao padrão = Não; igual a 21% do padrão (ex.: 40,00 -> 8,40) = Sim; qualquer outro valor ou fontes divergentes =
Indefinido (não decide, avisa). Quando Sim, o município é gravado como "<Município> (Deslocamento especial)", igual ao dashboard.

## Google
- Conta de serviço criada (projeto `agente-danthi`): agente-email@agente-danthi.iam.gserviceaccount.com — só enxerga a planilha das OS.
- A chave JSON fica só no computador do agente (fora do Drive e do git). Pastas/arquivos usam o Drive para desktop.
- A configuração do dashboard está no Drive em `dashboard-cef-config.json` (IDs, colunas, atividades, municípios).
- Objetivo de longo prazo: depender menos do Google; por isso o acesso à planilha fica atrás de `planilha.py`.

## Estado
- Pronto: classificador, leitor da convocação, valores da conclusão, regras de conclusão/cancelamento/revisão/PEPT sobre a planilha (`acoes.py`, `planilha.py`), 39 testes (`python -m pytest tests`).
- Pronto também: criação da OS a partir da convocação (item = maior item + 1; mês = mês atual; entrega = entrada + prazo da atividade; valores pelas tabelas; deslocamento especial detectado), conferida com a configuração real (`dashboard-cef-config.json`).
- Pronto também: pastas/arquivos pelo Drive para desktop (`drive.py`), leitura IMAP e movimentação (`caixa.py`),
  avisos no iPhone via ntfy com evento .ics da entrega (`notificar.py`), memória para nunca repetir (`estado.py`),
  rodada completa e retomável (`agente.py`) e execução (`python -m agente_email --uma-vez|--loop`). 49 testes.
- Caixa real: servidor `mail.danthiengenharia.com.br` OK (login testado pelo usuário); 628 e-mails na caixa de entrada.
  Proteções: `DESDE` obrigatório, `--simular`, reconhecimento de pastas existentes (INBOX.*) para não duplicar.
- SIOPI na entrada (decisão do usuário: uma OS completa por vez): para cada convocação o agente pede os dados ao agente do SIOPI
  (`siopi_pedido_<id>.json` na pasta Laudos do Drive) e ESPERA a resposta; salva pastas e documentos ('02 - Documentos') e só
  então insere a linha completa. Offline: não cria a OS, avisa e tenta na rodada seguinte; após 3 tentativas cria sem SIOPI e
  avisa (SIOPI_OBRIGATORIO=1 desliga isso). 65 testes.
- Tipologia: vem do campo 'Tipologia' do .txt; senão, do nome de uma opção no Assunto/Descrição/Observação; em acompanhamento
  de obra (E-401) assume 'Obra Residencial' (com aviso) e o SIOPI não a sobrescreve. Falta um exemplo real de E-401 para afinar.
- Agenda: iCloud via CalDAV (`agenda.py`), calendário 'Entregas OS', senha de aplicativo do Apple ID; cria/atualiza/remove
  compromissos (entrega, prazo de revisão); fila com retentativas. Não testado contra o iCloud real. 81 testes.
- Virada para a planilha real: ver INSTALAR.md ('Virada...'). `--simular` confere a planilha real (somente leitura),
  e-mails tratados do mais antigo ao mais novo, resumo único de avisos em lotes (>5). 83 testes.
- Mês de faturamento (coluna 'mes') e pasta do mês seguem a DATA DE ENTREGA (entrega 02/12 -> dez-26 / 2026-12);
  sem prazo na atividade usa o mês atual. Itens numerados pela data de emissão do e-mail. Reiteração de laudo = só avisa. 89 testes.
- Painel de status: batimento a cada 30 s (`saida/status.json` e `agente_status_email.json` na Laudos, lido pelo painel 'Agentes'
  do dashboard) + janela `painel_agente.pyw` (tkinter) com comandos pausar/retomar/rodar agora/parar/reiniciar. 96 testes.
- Decisão do usuário: o fluxo de entrada é sempre buscar no SIOPI; o botão 'Salvar OS' do dashboard fica para a
  reformulação visual (pode ser removido ou fundido ao 'Obter dados').
- Próximo: testar numa CÓPIA da planilha com a chave da conta de serviço e o IMAP reais (ver INSTALAR.md);
  conferência SIOPI das 23:55; completar categoria Novo/Usado pelo SIOPI.
- Pendente do usuário: pasta de destino do e-mail de revisão (hoje: não move, mas processa uma única vez).

## Estado em 29/11/2026 (versão r13, commit a4ae1a9+)
**Funcionando (testado pelo usuário no PC):** leitura IMAP (mail.danthiengenharia.com.br), pastas reais reconhecidas
(INBOX.Ordem de Serviço, INBOX.Conclusão OS, INBOX.Archive.Cancelamento OS, INBOX.Archive.Revisão OS, INBOX.Pendências PEPT),
OS criada completa (SIOPI antes da linha), deslocamento especial, tipologia E-401, mês = mês da entrega, itens pela data de emissão,
avisos ntfy no iPhone, `--simular` conferindo a planilha real, `--diagnostico`, painel `painel_agente.pyw` com batimento.
Lote real de 7 OS processado com sucesso em 28/11.

**Pendências abertas**
1. Botão "Ligar agente" do painel iniciou um Python sem `google-auth` (`ModuleNotFoundError: No module named 'google'`).
   No PC há 3 pythonw (`where pythonw`): Python312 (certo, 1º do PATH), WindowsApps e `AppData\Local\Python\bin`.
   r13 usa o 1º do PATH; NÃO confirmado. Pela linha de comando `python -m agente_email --loop` funciona.
   Para descobrir o Python usado: Get-CimInstance Win32_Process ... CommandLine -like '*agente_email*' ... ExecutablePath.
2. Tarefa agendada `AgenteEmailDanthi` nunca instalada (rodar `instalar_tarefa_windows.ps1`); sem ela o agente não volta após reinício.
3. Integrar o agente ao painel da bandeja `agentes.painel` (D:\Gerador de modelo sisDEA), que já supervisiona
   `simil.agente`, `analise.agente`, `siopi.agente` com `--raiz "<Laudos>"`. O agente aceita `python -m agente_email.agente --raiz "<Laudos>"`.
4. iCloud (agenda) implementado mas não configurado nem testado de verdade (ICLOUD_USUARIO/ICLOUD_SENHA de app).
5. Ainda não feitos: conferência SIOPI às 23:55; aviso de "agente parado" (PC desligado).
6. Remote Control: Daniel_PC aparece, mas as pastas são "not available" para sessões na nuvem; usar sessão local no PC.

**Lições:** esta sessão roda na nuvem — tudo foi testado com caixa/planilha/Drive simulados; erros do Windows só aparecem no PC.
Apagar `saida/estado.json` antes de reprocessar e-mails; o `.env` só é lido ao ligar (pausar/retomar não recarrega).
Cada OS criada dispara a análise (custo US$ 0,04–0,25) e às vezes a etapa 1 do SIMIL (rascunho no SIMIL não é desfeito ao apagar a pasta).

## Próxima fase: agente do gerador de modelos (SisDEA)
Fluxo: e-mail → dashboard → análise + etapa 1 SIMIL → vistoria (formulário) → **agente monta o modelo** → usuário escolhe.
- Avaliando: formulário de vistoria + SIOPI.
- Amostras, modo 1 (padrão): base regional com as AMOSTRAS DE MERCADO dos `.sda` já existentes em `Laudos\<mês>\<OS>\04 - Produtos\*.sda`
  (nunca os valores avaliados dos laudos). Filtros: bairro/raio, tipologia, faixa de área, idade da amostra; sem duplicatas.
- Suficiência NBR 14653-2 com k variáveis: grau III n ≥ 6(k+1), II ≥ 4(k+1), I ≥ 3(k+1). Se faltar → modo 2 (montador de banco de dados) ou aviso.
- Roda o gerador (só Windows), grava ranking/modelos/relatório de amostras em `04 - Produtos`, avisa no iPhone. A escolha final é do engenheiro.
- Falta saber: formato interno do `.sda` (texto/XML ou binário; tem data e fonte das amostras?), formato de entrada do gerador
  (provavelmente `.sda`), o que faz o montador de banco de dados, e se as escalas do formulário de vistoria batem com as variáveis dos modelos.
- Próximo passo combinado: o usuário enviar 2 arquivos `.sda` de OS de bairros próximos para identificar o formato e testar a deduplicação.
