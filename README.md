# Helpdesk client

Встраиваемый React/TypeScript виджет клиентской поддержки: авторизация, создание и просмотр чата, отправка текста и файлов.

## Запуск

```bash
npm install
npm run dev
```

Для авторизации незарегистрированного пользователя откройте страницу:

```text
http://localhost:5173/unregistered-login
```

Страница запрашивает имя, email и телефон, выполняет вход через `unregistered_login`, автоматически создаёт новый чат и открывает окно переписки.

Настройки можно передать через `.env.local`:

```env
# Для dev можно оставить пустым: Vite проксирует /api на backend.
VITE_API_BASE_URL=

VITE_HOST_ORIGIN=https://your-host.example

# Необязательно: Firebase Web config и VAPID key можно переопределить через env.
VITE_FIREBASE_API_KEY=
VITE_FIREBASE_AUTH_DOMAIN=
VITE_FIREBASE_PROJECT_ID=
VITE_FIREBASE_STORAGE_BUCKET=
VITE_FIREBASE_MESSAGING_SENDER_ID=
VITE_FIREBASE_APP_ID=
VITE_FIREBASE_VAPID_KEY=
```

Для production используется `.env.production`:

```env
VITE_API_BASE_URL=https://helpdesk.impuls-perm.ru/bc
VITE_WEB_SOCKET_URL=wss://helpdesk.impuls-perm.ru/bc/
# VITE_HOST_ORIGIN=https://crm.yourcompany.ru  # Опционально: разрешенный домен для iframe postMessage
```

Итоговый WebSocket-адрес чата будет иметь вид `wss://helpdesk.impuls-perm.ru/bc/ws/chats/{chatId}/messages`.

Сообщения отправляются через `multipart/form-data`: JSON части `data` содержит `{ "text": "..." }`, а выбранные файлы передаются отдельными частями `files`. Это необходимо, потому что backend принимает сообщение через `@RequestPart`.

В чате поддерживается предпросмотр изображений, PDF, TXT/RTF и видео (`mp4`, `mpeg`, `ogg`, `webm`, `mov`, `avi`, `mkv`, `mp2t`) с увеличением в модальном окне. DOC/DOCX, XLS/XLSX и PPT/PPTX показываются как доступные для открытия/скачивания документы; их встроенный просмотр требует конвертера на backend или внешнего viewer-сервиса.

JWT не сохраняется в `localStorage` или cookies. Для восстановления чата после обновления страницы текущая сессия хранится в `sessionStorage` до закрытия вкладки; пароль и внешний проверочный токен в хранилище не записываются. Формат `login_from_app` вынесен в `src/api.ts`.

В dev запрос авторизации выполняется именно на `http://localhost:5174/api/auth/login_from_app` (или на порт, который покажет Vite), а Vite проксирует его на `http://10.222.222.174:9092/api/auth/login_from_app`. После изменения `vite.config.ts` перезапустите `npm run dev`.

## Авторизация из внешнего приложения

Внешнее приложение может открыть виджет и передать данные через `postMessage`:

```js
widgetWindow.postMessage({
  type: 'helpdesk-auth',
  payload: {
    name: 'Иван',
    login: 'ivan',
    email: 'ivan@example.com',
    operId: '42',
    password: 'password',
    token: 'external-verification-token'
  }
}, 'https://your-widget.example')
```

После получения сообщения виджет передаёт данные в `POST /api/auth/login_from_app`, получает JWT и использует его в запросах чата. Для защиты от сообщений с других сайтов задайте `VITE_HOST_ORIGIN`. Если переменная не задана, сообщения принимаются от любого origin, поэтому для production её нужно указать.

При запросе к backend значение внешнего поля `login` отправляется как `username`.

`token` из внешнего приложения передаётся в `login_from_app` только для проверки backend. JWT, возвращённый endpoint в ответе, хранится в памяти и используется отдельно для запросов чата.

После получения JWT клиент вызывает `GET /api/chats/user_chats?login=<login>`. Если есть открытые чаты, выбирается самый новый по `created_date`, затем загружается его полная переписка через `GET /api/chats/{id}`. Если открытых чатов нет, отображается создание нового чата. При создании чата параметр `groupId` получает значение `operId` из внешнего приложения.

Кнопка «Выйти» завершает текущую сессию через `POST /api/auth/logout` и очищает данные авторизации из памяти. Пользователь также может закрыть открытое обращение самостоятельно по кнопке «Закрыть чат» (`POST /api/chats/{id}/close`).

При выходе после `login_from_app` виджет отправляет внешней странице сообщение `helpdesk-logout`. Внешняя страница должна обработать его и вернуть пользователя в свой интерфейс:

```js
window.addEventListener('message', (event) => {
  if (event.data?.type === 'helpdesk-logout') {
    // Вернуть пользователя на страницу внешнего приложения.
  }
})
```

После загрузки чата клиент подключается к WebSocket-каналам сообщений (`/ws/chats/{chatId}/messages`) и подключений оператора (`/ws/chats/{chatId}/connections`). Для production используется базовый адрес `wss://helpdesk.impuls-perm.ru/bc/`, для dev используется адрес из локальной конфигурации. Токен WebSocket не требуется. При разрыве соединение автоматически переподключается через 5 секунд.

Клиент сам формирует правильный путь к WebSocket-эндпоинтам (`/ws/chats/{chatId}/messages` и `/ws/chats/{chatId}/connections`).

## Push-уведомления Firebase

После успешной авторизации клиент запрашивает разрешение браузера на уведомления, получает FCM Web Push token и регистрирует его на backend:

```http
POST /api/fcm/register-token
Authorization: Bearer <JWT>
Content-Type: application/json
```

```json
{
  "token": "<FCM token>",
  "device_id": "<стабильный идентификатор браузера>",
  "device_name": "<user agent, максимум 100 символов>",
  "platform": "FCM"
}
```

В foreground уведомление показывается браузером сразу. В background его показывает Firebase service worker. Запрос разрешения выполняется при открытии чата; если браузер требует пользовательского действия, регистрация автоматически повторяется при первом клике или нажатии клавиши. Для production сайт должен работать через HTTPS; `localhost` разрешён браузерами для разработки. Firebase Web config и VAPID key являются публичными web-настройками и могут быть переопределены через `.env.local`.

Поле `token` нельзя обрезать: FCM-токены могут быть длиннее 100 символов. Backend должен хранить его в колонке длиной не менее 255 символов или типа `TEXT`.

Если чат открыт внутри iframe, браузер может запретить запрос разрешения. Внешняя страница должна добавить разрешение iframe:

```html
<iframe src="https://your-widget.example" allow="notifications"></iframe>
```

Надёжнее открывать чат в отдельной вкладке по HTTPS. Если разрешение ранее было заблокировано, его нужно включить в настройках уведомлений браузера для домена виджета.

## Отдельная авторизация незарегистрированного пользователя

Откройте `/unregistered-login`. Страница вызывает `POST /api/auth/unregistered_login` с телом:

```json
{
  "name": "Иван",
  "email": "ivan@example.com",
  "phone": "+79990000000"
}
```

После успешной авторизации клиент сразу создаёт новый чат через `POST /api/chats?groupId=00000000-0000-0000-0000-000000000009` и открывает его в интерфейсе переписки. Дополнительно страница отправляет родительскому окну сообщение `helpdesk-unregistered-auth` с JWT через `postMessage`. JWT не сохраняется в `localStorage` или cookies.

Кнопка «Выйти» завершает сессию и возвращает пользователя на `/unregistered-login`.

## Развертывание в Production

### 1. Сборка проекта
Для сборки production-версии выполните:

```bash
npm run build
```

Команда запускает проверку типов TypeScript (`tsc -b`) и Vite-сборку. Собранные оптимизированные статические файлы сохраняются в директорию `dist/`.

### 2. Переменные окружения (.env.production)
Файл `.env.production` применяется автоматически при запуске `npm run build`:

```dotenv
# Базовый URL бэкенда (с префиксом /bc, если бэкенд развернут в контексте /bc)
VITE_API_BASE_URL=https://helpdesk.impuls-perm.ru/bc

# Базовый адрес WebSocket сервера
VITE_WEB_SOCKET_URL=wss://helpdesk.impuls-perm.ru/bc/

# Опционально: разрешенный Origin для безопасного postMessage (при встраивании виджета в iframe)
# VITE_HOST_ORIGIN=https://crm.yourcompany.ru
```

### 3. Настройка веб-сервера (Nginx)

Поскольку приложение является Single Page Application (SPA) с прямыми маршрутами (например, `/unregistered-login`), веб-сервер обязательно должен перенаправлять все запросы к несуществующим путям на `index.html`.

Пример конфигурационного файла Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name helpdesk.impuls-perm.ru;

    ssl_certificate /etc/letsencrypt/live/helpdesk.impuls-perm.ru/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/helpdesk.impuls-perm.ru/privkey.pem;

    root /var/www/helpdesk-client/dist;
    index index.html;

    # SPA fallback: все маршруты ведут на index.html
    location / {
        try_files $uri $uri/ /index.html;
    }

    # Долгосрочное кэширование хешированных статических ассетов
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, immutable";
    }

    # Проксирование WebSocket (если сокет проксируется через тот же хост)
    location /bc/ws/ {
        proxy_pass http://127.0.0.1:9092/bc/ws/;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_read_timeout 3600s;
    }
}
```

### 4. Требования к CORS на бэкенде
На боевом сервере бэкенда (Spring Boot) в конфигурации CORS (`allowedOrigins` / `CorsConfiguration`) должен быть явно разрешен домен, на котором хостится клиент (например, `https://helpdesk.impuls-perm.ru`), иначе браузер заблокирует авторизацию и запросы с кодом `403 Invalid CORS request`.

### 5. Требование HTTPS для Push-уведомлений
Web Push уведомления (Firebase Cloud Messaging и Service Worker `public/firebase-messaging-sw.js`) требуют валидного SSL-сертификата (`https://`). В незащищенном окружении `http://` браузеры отключают регистрацию Service Worker (за исключением `localhost`).

### 6. Развертывание в поддиректорию (Subpath)
Если клиент будет открываться не из корня домена (`https://domain.ru/`), а из вложенной папки (например, `https://domain.ru/chat/`), укажите свойство `base` в `vite.config.ts`:

```typescript
export default defineConfig({
  base: '/chat/',
  // ...
})
```
