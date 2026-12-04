#!/bin/bash
# Instala (ou atualiza) no Mac a leitura diária das bancas que recusam o servidor
# (Quadrix, Cesgranrio) para a Biblioteca de Editais da PersisteIA.
# - copia o programa para ~/.persisteia-catalogo (fora de Documentos: o macOS bloqueia
#   tarefas automáticas lá);
# - cria a chave de envio, se ainda não existir (fica só no arquivo, nunca na tela);
# - agenda todo dia às 7h30 (se o Mac estiver desligado, roda quando ligar).
# Uso: bash scripts/instalar-catalogo-mac.sh
set -e
cd "$(dirname "$0")/.."
PASTA="$HOME/.persisteia-catalogo"
ROTULO="br.com.persisteia.catalogo"
PLIST="$HOME/Library/LaunchAgents/$ROTULO.plist"
NODE="$(command -v node || echo /opt/homebrew/bin/node)"

mkdir -p "$PASTA"; chmod 700 "$PASTA"
cp api/_bancas.js scripts/catalogo-mac.js "$PASTA/"
if [ ! -s "$PASTA/chave" ]; then
  ( umask 077; openssl rand -hex 32 > "$PASTA/chave" )
  echo "Chave nova criada em $PASTA/chave (cadastre na Vercel como CATALOGO_CHAVE)."
fi
chmod 600 "$PASTA/chave"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$ROTULO</string>
  <!-- todo dia às 7h30: Quadrix e Cesgranrio para a Biblioteca de Editais da PersisteIA -->
  <key>ProgramArguments</key><array>
    <string>$NODE</string><string>$PASTA/catalogo-mac.js</string>
  </array>
  <key>WorkingDirectory</key><string>$PASTA</string>
  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>7</integer><key>Minute</key><integer>30</integer></dict>
  <key>StandardOutPath</key><string>$PASTA/registro.log</string>
  <key>StandardErrorPath</key><string>$PASTA/registro.log</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/bin:/bin</string></dict>
</dict></plist>
EOF
launchctl bootout "gui/$(id -u)/$ROTULO" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Agendado: todo dia às 7h30. Registro em $PASTA/registro.log"
