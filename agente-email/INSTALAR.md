# Instalar o agente no PC (Windows) ou no Mac Mini

Pré-requisitos: Python 3.11+, Drive para desktop (com a pasta `Laudos` visível), conta de serviço do Google
(veja docs/CONTA_DE_SERVICO.md) e o app **ntfy** no iPhone.

1. Baixe esta pasta (`agente-email/`) para o computador, por exemplo `C:\agente\agente-email`.
2. No terminal da pasta:  `pip install -r requirements.txt`
3. Copie `.env.exemplo` para `.env` e preencha (senha do e-mail, caminhos, tópico do ntfy).
   Copie `config.exemplo.json` para `config.json` (pastas do e-mail e regra de revisão).
3b. **Descobrir o servidor de e-mail e conferir a conta:** preencha só `IMAP_USUARIO` e `IMAP_SENHA` no `.env`
   e rode `python -m agente_email --testar-email`. Ele tenta os servidores prováveis (mail.seudominio...),
   mostra qual funcionou (copie para `IMAP_SERVIDOR`) e diz quais pastas já existem. Não mostra a senha.
4. **Aviso no iPhone:** instale o app ntfy, toque em "+" e assine o mesmo tópico escrito em `NTFY_TOPICO`
   (use um nome longo e difícil de adivinhar, ele é a "senha" do canal).
5. **Teste sem risco primeiro:** faça uma cópia da planilha, compartilhe com a conta de serviço e aponte
   o `CONFIG_DASHBOARD` para uma cópia do arquivo de configuração com o `sid` da planilha de teste.
   Rode `python -m agente_email --uma-vez` e confira a linha criada, as pastas e o aviso.
5b. **Proteção dos e-mails antigos (obrigatório):** a caixa tem centenas de e-mails antigos. No `.env`, preencha
   `DESDE=AAAA-MM-DD` com o dia a partir do qual o agente deve agir (ex.: `DESDE=2026-11-28`). Sem isso ele não roda.
   Antes de rodar de verdade, use `python -m agente_email --simular`: ele só LISTA o que faria, sem alterar nada.
6. **Rodar sempre:** `python -m agente_email --loop` (a cada 5 minutos).
   **Uso diário, sem terminal aberto:** clique com o botão direito em `instalar_tarefa_windows.ps1` > *Executar com o PowerShell*.
   Ele registra o agente para iniciar sozinho ao entrar no Windows, sem janela, e reiniciar se parar. Para remover: `parar_tarefa_windows.ps1`.
   Requisitos: o PC ligado, **com o seu usuário conectado** (o Drive `G:` só existe depois do login; por isso NÃO usar a conta SYSTEM),
   com suspensão desativada (*Configurações > Sistema > Energia*: "Nunca" ao ligar na tomada) e o Drive para desktop abrindo com o Windows.
   No Mac Mini: um `launchd` com o mesmo comando (posso escrever o arquivo quando o equipamento chegar).

Registros em `saida/agente.log`; memória do que já foi feito em `saida/estado.json` (não apagar).
Se o agente não conseguir fazer algo, ele não altera nada e avisa no celular.

## Dados do SIOPI (automático)
Para cada convocação, o agente **primeiro** pede os dados ao **agente do SIOPI** (o mesmo do botão "Obter dados") e espera a
resposta. Só então salva as pastas e os documentos e, por último, insere a linha **já completa** na planilha. Uma OS por vez.
O agente do SIOPI precisa estar ligado com o Drive para desktop. Se não responder, a OS **não é criada pela metade**: o e-mail
fica na caixa, você recebe um aviso e a rodada seguinte tenta de novo. Depois de 3 tentativas ele cria a OS sem os dados do SIOPI
(para não perder a demanda) e avisa; com `SIOPI_OBRIGATORIO=1` ele nunca faz isso e continua tentando.
Para desligar esse passo: `SIOPI=0` no `.env`.

**Atenção ao testar com pasta local:** os pedidos ao SIOPI precisam ir para a pasta `Laudos` do **Drive**, que é a que o
agente do SIOPI vigia. Se o `PASTA_LAUDOS` do teste for uma pasta local, preencha também
`SIOPI_PASTA=G:\Meu Drive\Danthi\Caixa Economica Federal\Laudos`. Para refazer os pedidos que ficaram sem resposta:
`python -m agente_email --refazer-siopi` e depois `--uma-vez`.

## Agenda automática no iPhone (iCloud)
O agente cria o compromisso de entrega de cada OS direto na sua agenda do iCloud (aparece no iPhone, Mac e iPad), atualiza se
mudar e **remove** quando a OS é concluída ou cancelada. Em revisão, cria também o compromisso do prazo.
1. No navegador, entre em https://appleid.apple.com → *Entrar e segurança* → *Senhas de apps* → crie uma senha (nome: "agente").
   Copie a senha (formato `xxxx-xxxx-xxxx-xxxx`). **Não use a senha do Apple ID.**
2. No `.env`:
   ```
   ICLOUD_USUARIO=seu e-mail do Apple ID
   ICLOUD_SENHA=a senha de app
   ICLOUD_CALENDARIO=Entregas OS
   ```
3. Rode normalmente. O agente cria o calendário "Entregas OS" na primeira vez. Se falhar, ele tenta de novo nas rodadas seguintes
   e avisa no iPhone. Sem `ICLOUD_USUARIO`, ele volta a mandar o arquivo .ics no aviso.

## Virada para a planilha real (primeira vez, com várias demandas)
1. **Backup:** na planilha real, *Arquivo → Fazer uma cópia* (ou *Histórico de versões → Nomear a versão atual*).
2. **Compartilhe a planilha REAL** com `agente-email@agente-danthi.iam.gserviceaccount.com` (Editor). Até aqui só a cópia estava.
3. No `.env`: `CONFIG_DASHBOARD=G:\Meu Drive\dashboard-cef-config.json`, `PASTA_LAUDOS=` a `Laudos` do Drive, apague a linha
   `SIOPI_PASTA`, e `DESDE=` o dia do e-mail mais antigo que AINDA NÃO está na planilha.
4. **Apague `saida\estado.json`** (é a memória do teste).
5. `python -m agente_email --simular`: lista cada e-mail com o que será feito e confere a planilha real (somente leitura):
   "CRIAR item N", "JÁ ESTÁ NA PLANILHA (ignorada)", "OS NÃO ESTÁ NA PLANILHA". Confira o RESUMO no fim.
6. Só então `python -m agente_email --uma-vez`. Os e-mails são tratados do mais antigo ao mais novo; cada OS espera o SIOPI e entra
   completa. Com mais de 5 e-mails, o iPhone recebe **um resumo** (alertas continuam individuais).
7. Conferiu? `python -m agente_email --loop` (e o início automático com o Windows).

## Ver se o agente está ligado
- **No Windows:** dê dois cliques em `painel_agente.pyw`. A janela mostra a bolinha (verde = online, amarelo = pausado, vermelho =
  problema ou offline), a última e a próxima rodada e a atividade recente, com botões **Pausar, Retomar, Rodar agora, Limpar alerta,
  Ligar, Parar e Forçar parada, Abrir log**. Pode fechar a janela: o agente continua rodando. Dica: botão direito > *Enviar para > Área de trabalho*
  cria um atalho. Se a janela mostrar OFFLINE, o agente não deu sinal nos últimos 2,5 minutos.
- **No dashboard:** o painel "Agentes" (canto da tela) passa a mostrar o "Agente de e-mail" com os mesmos botões de pausar/retomar.
  O agente grava um batimento a cada 30 s em `agente_status_email.json` na pasta Laudos do Drive.
