# Mac Mini como servidor do agente de e-mail

## 1. Preparar o Mac (uma vez)
- **Energia** (Ajustes do Sistema > Energia/Bateria): impedir repouso automático; ligar "Iniciar após falta de energia".
- **Login automático** do seu usuário (Ajustes > Usuários e Grupos). Sem login, o Drive e o agente não iniciam.
  Obs.: com FileVault ligado o macOS não permite login automático; decida qual prefere.
- **Google Drive para desktop** instalado, logado e iniciando com o Mac. A pasta fica em
  `~/Library/CloudStorage/GoogleDrive-SEU-EMAIL/Meu Drive/...`. Use "Espelhar" ou deixe a pasta Laudos disponível offline.
- **Python 3.12** do python.org (inclui o tkinter do painel) e o **Git**.

## 2. Instalar o agente
```
mkdir -p ~/Agente && cd ~/Agente
git clone --branch claude/acesso-sessao-anterior-epyqfc https://github.com/danthiengenharia-eng/Dashboard-V2.git
cp -R Dashboard-V2/agente-email ~/Agente/agente-email && cd ~/Agente/agente-email
python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt
```
## 3. Segredos (copiar do PC por pendrive/AirDrop, nunca por e-mail ou chat)
- `google-sa.json` → `~/Agente/google-sa.json` e depois `chmod 600 ~/Agente/google-sa.json`
- `.env` → `~/Agente/agente-email/.env`, trocando os caminhos para os do Mac (veja `.env.exemplo`) e `chmod 600 .env`.

## 4. Conferir e ligar
```
.venv/bin/python -m agente_email --diagnostico
.venv/bin/python -m agente_email --testar-email
.venv/bin/python -m agente_email --simular
bash instalar_mac.sh          # serviço do macOS: liga sozinho e religa se cair
```
Painel: `.venv/bin/python painel_agente.pyw`. Para remover o serviço: `bash parar_mac.sh`.

## 5. Importante: um agente por vez
Desligue o agente de e-mail do PC Windows antes de ligar o do Mac, e copie o `saida/estado.json` do PC para o Mac
(senão o Mac não sabe o que já foi tratado). Dois agentes lendo a mesma caixa criariam OS em dobro.

## 6. O que NÃO vai para o Mac (ainda)
O agente de e-mail depende do **agente do SIOPI** (e a análise e o SIMIL vêm depois), que hoje rodam no PC Windows
(`D:\Gerador de modelo sisDEA`). Enquanto eles estiverem no PC, o PC precisa ficar ligado. O **SisDEA/gerador de modelos só roda
no Windows**. Migrar SIOPI/SIMIL/análise para o Mac é uma etapa à parte (precisa do código deles).
