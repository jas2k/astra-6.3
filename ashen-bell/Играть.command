#!/bin/zsh
set -eu
cd -- "${0:A:h}"
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
address="http://127.0.0.1:5186/"
if curl --silent --fail --max-time 2 "$address" | grep -q 'Пепельный звон'; then
  open -a "Google Chrome" "$address" || open "$address"
  exit 0
fi
echo 'Пепельный звон • Собор Безмолвия'
echo 'Оставьте это окно открытым во время игры. Для остановки нажмите Control+C.'
if [[ -x node_modules/.bin/vite ]]; then
  export BROWSER="Google Chrome"
  if [[ -f dist/index.html ]]; then
    exec node_modules/.bin/vite preview --host 127.0.0.1 --port 5186 --strictPort --open
  fi
  exec node_modules/.bin/vite --host 127.0.0.1 --port 5186 --strictPort --open
fi
echo 'Откройте папку проекта в Терминале и выполните npm ci для восстановления зависимостей.'
read -r '?Нажмите Enter для выхода.'
