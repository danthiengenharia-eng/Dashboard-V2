#!/bin/bash
# Instala o agente de e-mail como serviço do macOS (launchd): inicia ao entrar no usuário, sem janela,
# e é religado automaticamente se parar. Uso:  bash instalar_mac.sh        (instala e liga)
#                                              bash instalar_mac.sh --plist (só mostra o arquivo, sem instalar)
set -euo pipefail
PASTA="$(cd "$(dirname "$0")" && pwd)"
ROTULO="com.danthi.agente-email"
DESTINO="$HOME/Library/LaunchAgents/$ROTULO.plist"
if [ -x "$PASTA/.venv/bin/python" ]; then PY="$PASTA/.venv/bin/python"; else PY="$(command -v python3)"; fi
[ -n "$PY" ] || { echo "python3 não encontrado. Instale o Python 3.12 (python.org) e rode de novo."; exit 1; }
mkdir -p "$PASTA/saida"
PLIST=$(cat <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$ROTULO</string>
  <key>ProgramArguments</key><array><string>$PY</string><string>-m</string><string>agente_email</string><string>--loop</string></array>
  <key>WorkingDirectory</key><string>$PASTA</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>60</integer>
  <key>ProcessType</key><string>Background</string>
  <key>StandardOutPath</key><string>$PASTA/saida/launchd.out.log</string>
  <key>StandardErrorPath</key><string>$PASTA/saida/launchd.err.log</string>
</dict></plist>
XML
)
if [ "${1:-}" = "--plist" ]; then echo "$PLIST"; exit 0; fi
"$PY" -c "import google.auth, requests" 2>/dev/null || { echo "Faltam módulos. Rode: \"$PY\" -m pip install -r \"$PASTA/requirements.txt\""; exit 1; }
mkdir -p "$HOME/Library/LaunchAgents"
echo "$PLIST" > "$DESTINO"
launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$DESTINO"
launchctl kickstart -k "gui/$(id -u)/$ROTULO"
echo "Pronto. O agente está rodando em segundo plano e iniciará sozinho ao entrar no Mac."
echo "Acompanhe: $PASTA/saida/agente.log   ·   Painel: python3 \"$PASTA/painel_agente.pyw\""
