#!/bin/sh
# Деплой Worker'а ios-install-qr (мерж catalog.json + catalog-other.json).
# Токен: сначала /root/.cf_workers_token, иначе CLOUDFLARE_API_TOKEN из окружения.
# Нужны права: Workers Scripts:Edit, Workers KV Storage:Edit
# (шаблон Cloudflare "Edit Cloudflare Workers").
set -e
cd "$(dirname "$0")"
# Cloudflare доступен напрямую; socks5:// из окружения wrangler/node не понимает
# («Invalid URL protocol»), поэтому прокси-переменные снимаем.
unset HTTPS_PROXY HTTP_PROXY ALL_PROXY https_proxy http_proxy all_proxy
# В окружении бывает CLOUDFLARE_API_TOKEN без прав на Workers — файл главнее.
if [ -f /root/.cf_workers_token ]; then
  CLOUDFLARE_API_TOKEN=$(cat /root/.cf_workers_token)
fi
[ -n "$CLOUDFLARE_API_TOKEN" ] || { echo "нет CLOUDFLARE_API_TOKEN (файл /root/.cf_workers_token или env)"; exit 1; }
export CLOUDFLARE_API_TOKEN
# Только wrangler@4: локальный 3.x на этом токене отдаёт «No access to the specified service».
npx --yes wrangler@4 deploy
