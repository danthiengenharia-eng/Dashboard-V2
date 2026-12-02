# Plano: Mac Mini como servidor central da Danthi

**Decisão (02/12/2026):** tudo que é operacional roda no Mac Mini (sempre ligado). O PC Windows fica só com o SisDEA
(gerador de modelos), por limitação do SisDEA ao Windows.

## Arquitetura alvo
| Máquina | O que roda |
|---|---|
| **Mac Mini** (24 h) | Drive para desktop · agente de e-mail · agente do SIOPI · agente de análise · agente do SIMIL · supervisor (barra de menus, no lugar do painel da bandeja) · avisos (ntfy) · conferência SIOPI 23:55 · aviso de "agente parado" |
| **PC Windows** | SisDEA + agente do gerador de modelos, que atende pedidos `sisdea_pedido_*.json` na pasta Laudos |

Os agentes se comunicam por arquivos na pasta Laudos (Drive). Por isso dá para migrar **um agente por vez**.
Regra de ouro: **nunca o mesmo agente ligado nas duas máquinas** (duplicaria OS, rascunhos no SIMIL e custo de análise).

## Ordem de migração (menor risco primeiro)
1. **Base do Mac:** energia (sem repouso, religar após queda de luz), login automático, Drive para desktop, Python 3.12, Git,
   Chrome, Claude Code. Nobreak e cabo de rede recomendados.
2. **Agente de e-mail + agente do SIOPI juntos.** O e-mail espera o SIOPI pegar o pedido em até 90 s; com os dois em máquinas
   diferentes o pedido e a resposta passam duas vezes pela nuvem do Drive e podem estourar esse prazo.
   Primeiro login no SIOPI pelo Chrome do Mac (mesmo IP residencial de hoje).
3. **Agente de análise** (usa a chave da API da Anthropic; custo por OS).
4. **Agente do SIMIL** (Chrome; preencher etapa 1 e 2).
5. **Supervisor** na barra de menus do Mac (liga/pausa/reinicia os agentes, mostra online/offline) e serviços launchd.
6. **PC só com o SisDEA:** um agente do gerador que atende a fila de pedidos quando o PC estiver ligado.
   Opcional: o Mac acorda o PC por Wake-on-LAN quando houver pedido (exige cabo de rede e WoL ligado na BIOS/Windows).
7. Desligar e remover os agentes antigos do PC.

## O que precisa mudar no código dos agentes atuais (D:\Gerador de modelo sisDEA) para rodar no Mac
- Caminhos fixos do Windows (`G:\...`, `D:\...`) → configuráveis (`--raiz`, `.env`).
- **Caminhos gravados nos JSON com barra invertida** (ex.: `2026-12\S1558-...\simil_pedido_...json`) → normalizar para funcionar nas duas máquinas durante a transição.
- Chrome/Playwright: perfil, caminho do navegador e janelas (no Mac o Playwright usa o próprio Chromium ou o Chrome instalado).
- Painel da bandeja (Windows) → barra de menus no Mac.
- Coisas só do Windows: `os.startfile`, `creationflags`, `pywin32`, Agendador de Tarefas → equivalentes do macOS (launchd).
- Codificação de texto (cp1252 vs UTF-8) nos arquivos lidos da CEF.

## Segredos (levar por pendrive/AirDrop, nunca por e-mail ou chat)
`google-sa.json`, `.env` de cada agente (senhas do e-mail, SIOPI, SIMIL), chave da API da Anthropic. No Mac, `chmod 600`.
