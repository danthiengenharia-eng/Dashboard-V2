#!/bin/bash
# Para o agente e remove a inicialização automática no macOS.
ROTULO="com.danthi.agente-email"
launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null && echo "Agente parado." || echo "O serviço não estava instalado."
rm -f "$HOME/Library/LaunchAgents/$ROTULO.plist"
pkill -f "agente_email" 2>/dev/null || true
echo "Inicialização automática removida."
