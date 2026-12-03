import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  closeChat,
  createChat,
  getChat,
  getOperGroup,
  getUserChats,
  loginFromApp,
  logout,
  markMessageAsRead,
  registerFcmToken,
  sendMessage,
  setOnTokenRefreshed,
  UNREGISTERED_GROUP_ID,
} from './api'
import type {
  Chat,
  ChatCreateInput,
  ExternalAuthInput,
  HelpdeskFile,
  ManualAuthInput,
  Message,
} from './api'
import { ChatHeader } from './components/ChatHeader'
import { ChatRatingBox } from './components/ChatRatingBox'
import { ConfirmModal } from './components/ConfirmModal'
import { FilePreviewModal } from './components/FilePreviewModal'
import { MessageComposer } from './components/MessageComposer'
import { MessageList } from './components/MessageList'
import { UnregisteredLoginForm } from './components/UnregisteredLoginForm'
import { registerFirebaseMessaging } from './firebase'
import { useChatWebSocket } from './hooks/useChatWebSocket'
import './App.css'

const allowedHostOrigin = import.meta.env.VITE_HOST_ORIGIN ?? ''
const authMessageType = 'helpdesk-auth'
const logoutMessageType = 'helpdesk-logout'
const unregisteredPath = '/unregistered-login'
const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024 // 25 MB

const initialProfile: ManualAuthInput = {
  name: '',
  login: '',
  email: '',
  operId: '',
  password: '',
  token: '',
}

const sessionStorageKey = 'helpdesk-session'
type StoredSession = {
  token: string
  profile: ManualAuthInput
  chat: Chat | null
  authMode: 'external' | 'unregistered'
}

function readStoredSession(): StoredSession | null {
  try {
    const value = sessionStorage.getItem(sessionStorageKey)
    if (!value) return null
    const session = JSON.parse(value) as StoredSession
    return session.token && session.profile && session.authMode ? session : null
  } catch {
    return null
  }
}

function clearStoredSession() {
  sessionStorage.removeItem(sessionStorageKey)
}

function getWebDeviceId() {
  const storageKey = 'helpdesk-web-device-id'
  const existingId = window.localStorage.getItem(storageKey)
  if (existingId) return existingId
  const deviceId = crypto.randomUUID()
  window.localStorage.setItem(storageKey, deviceId)
  return deviceId
}

function flattenMessages(chat: Chat | null): Message[] {
  return (chat?.connections?.flatMap((connection) => connection.messages ?? []) ?? [])
    .map((message, index) => ({ message, index }))
    .sort((left, right) => {
      const leftDateStr = left.message.date ?? left.message.created_date
      const rightDateStr = right.message.date ?? right.message.created_date
      const leftDate = leftDateStr ? Date.parse(leftDateStr) : Number.POSITIVE_INFINITY
      const rightDate = rightDateStr ? Date.parse(rightDateStr) : Number.POSITIVE_INFINITY
      return leftDate - rightDate || left.index - right.index
    })
    .map(({ message }) => message)
}

function mergeChat(prev: Chat | null, patch: Partial<Chat>): Chat | null {
  if (!prev) {
    return patch.id ? (patch as Chat) : null
  }
  return {
    ...prev,
    ...patch,
    connections: patch.connections?.length ? patch.connections : prev.connections,
  }
}

export default function App() {
  const storedSession = readStoredSession()
  if (window.location.pathname.endsWith(unregisteredPath)) {
    if (storedSession?.authMode === 'unregistered') {
      return (
        <ChatPage
          initialToken={storedSession.token}
          initialProfile={storedSession.profile}
          initialChat={storedSession.chat}
          authMode={storedSession.authMode}
        />
      )
    }
    return (
      <UnregisteredLoginForm
        onAuthorized={({ token, chat, profile }) => {
          sessionStorage.setItem(
            sessionStorageKey,
            JSON.stringify({
              token,
              profile: {
                name: profile.name,
                login: profile.email,
                email: profile.email,
                operId: UNREGISTERED_GROUP_ID,
                password: '',
                token: '',
              },
              chat,
              authMode: 'unregistered',
            }),
          )
          window.location.reload()
        }}
      />
    )
  }

  if (storedSession) {
    return (
      <ChatPage
        initialToken={storedSession.token}
        initialProfile={storedSession.profile}
        initialChat={storedSession.chat}
        authMode={storedSession.authMode}
      />
    )
  }

  return <ChatPage />
}

function ChatPage({
  initialToken = null,
  initialProfile: providedProfile = initialProfile,
  initialChat = null,
  authMode = 'none',
}: {
  initialToken?: string | null
  initialProfile?: ManualAuthInput
  initialChat?: Chat | null
  authMode?: 'none' | 'external' | 'unregistered'
}) {
  const [profile, setProfile] = useState(providedProfile)
  const [token, setToken] = useState<string | null>(initialToken)
  const [chat, setChat] = useState<Chat | null>(initialChat)
  const [sessionAuthMode, setSessionAuthMode] = useState(authMode)
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notificationError, setNotificationError] = useState('')
  const [optimisticMessages, setOptimisticMessages] = useState<Message[]>([])
  const [previewFile, setPreviewFile] = useState<HelpdeskFile | null>(null)
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)

  function handleAddFiles(newFiles: File[]) {
    if (chat?.is_open === false) return
    const validFiles: File[] = []
    const oversized: string[] = []

    for (const file of newFiles) {
      if (file.size > MAX_FILE_SIZE_BYTES) {
        oversized.push(`${file.name} (${(file.size / (1024 * 1024)).toFixed(1)} МБ)`)
      } else {
        validFiles.push(file)
      }
    }

    if (oversized.length > 0) {
      setError(`Файл(ы) превышают лимит 25 МБ: ${oversized.join(', ')}`)
    } else {
      setError('')
    }

    if (validFiles.length > 0) {
      setFiles((prev) => [...prev, ...validFiles])
    }
  }

  const notificationUnsubscribeRef = useRef<(() => void) | undefined>(undefined)
  const notificationStartedRef = useRef(false)

  // Listen to automatic token refresh from api.ts interceptor
  useEffect(() => {
    setOnTokenRefreshed((newToken) => {
      setToken(newToken)
      setProfile((prev) => ({ ...prev, token: newToken }))
    })
    return () => setOnTokenRefreshed(null)
  }, [])

  const serverMessages = useMemo(() => flattenMessages(chat), [chat])
  const messages = useMemo(() => {
    if (optimisticMessages.length === 0) return serverMessages
    return [...serverMessages, ...optimisticMessages]
  }, [serverMessages, optimisticMessages])

  // Sync to sessionStorage
  useEffect(() => {
    if (!token || sessionAuthMode === 'none') return
    sessionStorage.setItem(
      sessionStorageKey,
      JSON.stringify({
        token,
        profile: { ...profile, password: '', token: '' },
        chat,
        authMode: sessionAuthMode,
      }),
    )
  }, [chat, profile, sessionAuthMode, token])

  // Refresh restored session chat on mount or fetch user chats on login
  useEffect(() => {
    if (!token) return
    let cancelled = false

    if (initialChat?.id) {
      void getChat(initialChat.id, token)
        .then((latestChat) => {
          if (!cancelled && latestChat) setChat(latestChat)
        })
        .catch(() => {})
      return () => {
        cancelled = true
      }
    }

    if (!profile.login) return
    void Promise.resolve().then(() => {
      if (!cancelled) setBusy(true)
    })
    getUserChats(profile.login, token)
      .then(async (chats) => {
        if (cancelled || chats.length === 0) return
        const openChats = chats
          .filter((candidate) => candidate.is_open !== false)
          .sort((left, right) => {
            const leftDate = left.created_date ? Date.parse(left.created_date) : 0
            const rightDate = right.created_date ? Date.parse(right.created_date) : 0
            return rightDate - leftDate
          })
        const latestOpenChat = openChats[0]
        if (latestOpenChat) {
          const latestChat = await getChat(latestOpenChat.id, token)
          if (!cancelled) setChat(latestChat)
        }
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : 'Не удалось загрузить ваши чаты')
      })
      .finally(() => {
        if (!cancelled) setBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [initialChat?.id, profile.login, token])

  // Push notifications
  useEffect(() => {
    if (!token || !chat?.id || notificationStartedRef.current) return

    let disposed = false
    const setupNotifications = async () => {
      if (disposed || notificationStartedRef.current) return
      notificationStartedRef.current = true
      try {
        const { fcmToken, unsubscribe } = await registerFirebaseMessaging((notification) => {
          if (notification.title || notification.body) {
            new Notification(notification.title ?? 'Новое сообщение', {
              body: notification.body,
              icon: '/favicon.svg',
            })
          }
        })
        await registerFcmToken(
          {
            token: fcmToken,
            device_id: getWebDeviceId(),
            device_name: navigator.userAgent.slice(0, 100),
            platform: 'FCM',
          },
          token,
        )
        notificationUnsubscribeRef.current = unsubscribe
        window.removeEventListener('pointerdown', retryOnInteraction)
        window.removeEventListener('keydown', retryOnInteraction)
      } catch (cause) {
        notificationStartedRef.current = false
        const message = cause instanceof Error ? cause.message : String(cause)
        const permission = 'Notification' in window ? Notification.permission : 'unsupported'
        let isIframe = false
        try {
          isIframe = window.self !== window.top
        } catch {
          isIframe = true
        }
        if (isIframe) {
          setNotificationError('Уведомления в iframe должен разрешить родительский сайт. Добавьте allow="notifications" для iframe.')
        } else if (permission === 'denied') {
          setNotificationError('Уведомления заблокированы в настройках браузера для этого сайта.')
        } else if (!window.isSecureContext) {
          setNotificationError('Push-уведомления работают только через HTTPS или на localhost.')
        } else {
          setNotificationError(`Не удалось зарегистрировать push-уведомления: ${message}`)
        }
      }
    }
    const retryOnInteraction = () => {
      void setupNotifications()
    }

    void setupNotifications()
    window.addEventListener('pointerdown', retryOnInteraction, { once: true })
    window.addEventListener('keydown', retryOnInteraction, { once: true })
    return () => {
      disposed = true
      window.removeEventListener('pointerdown', retryOnInteraction)
      window.removeEventListener('keydown', retryOnInteraction)
    }
  }, [chat?.id, token])

  useEffect(() => () => {
    notificationUnsubscribeRef.current?.()
  }, [])

  // Listen to host window postMessage authentication
  useEffect(() => {
    async function receiveHostAuth(
      event: MessageEvent<{
        type?: string
        payload?: Partial<ExternalAuthInput>
      }>,
    ) {
      if (allowedHostOrigin && event.origin !== allowedHostOrigin) return
      if (event.data?.type !== authMessageType || !event.data.payload) return

      const payload = event.data.payload
      if (!payload.name || !payload.login || !payload.email || payload.operId === undefined || !payload.password || !payload.token) {
        setError('Внешнее приложение передало неполные данные авторизации.')
        return
      }

      setBusy(true)
      setError('')
      try {
        const nextProfile: ExternalAuthInput = {
          name: payload.name,
          login: payload.login,
          email: payload.email,
          operId: payload.operId,
          password: payload.password,
          token: payload.token,
        }
        const nextToken = await loginFromApp(nextProfile)
        setProfile(nextProfile)
        setToken(nextToken)
        setSessionAuthMode('external')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось войти через внешнее приложение')
      } finally {
        setBusy(false)
      }
    }

    window.addEventListener('message', receiveHostAuth)
    return () => window.removeEventListener('message', receiveHostAuth)
  }, [])

  // WebSocket for chat messages and operator connections
  const connectionStatus = useChatWebSocket({
    chatId: chat?.id,
    onChatUpdated: (chatUpdate) => {
      setChat((prev) => mergeChat(prev, chatUpdate))
      if (chatUpdate.is_open === false) {
        setShowCloseConfirm(false)
      }
    },
    onRefreshChat: () => {
      if (!chat?.id) return
      void getChat(chat.id, token)
        .then((latestChat) => {
          if (latestChat) {
            setChat(latestChat)
            setOptimisticMessages([])
          }
        })
        .catch(() => {})
    },
    onError: (err) => setError(err),
  })

  // Auto-mark support messages as read
  useEffect(() => {
    if (!chat?.id) return
    const unreadSupportMessages = messages.filter(
      (m) =>
        (m.isSupport || m.is_support) &&
        (m.is_read === false || m.isRead === false) &&
        m.id,
    )
    for (const msg of unreadSupportMessages) {
      if (msg.id) {
        void markMessageAsRead(msg.id, token)
      }
    }
  }, [chat?.id, messages, token])

  function updateProfile(field: keyof ManualAuthInput, value: string | number) {
    setProfile((current) => ({ ...current, [field]: value }))
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const nextToken = await loginFromApp(profile)
      setToken(nextToken)
      setSessionAuthMode('external')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось войти')
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateChat(event: FormEvent) {
    event.preventDefault()
    if (!profile.operId && !token) {
      setError('Не указан ID оператора.')
      return
    }
    setBusy(true)
    setError('')
    const input: ChatCreateInput = {
      name: profile.name,
      login: profile.login,
      email: profile.email,
      phone: '—',
      message: 'Новый запрос в поддержку',
    }
    try {
      let targetGroupId = profile.operId || UNREGISTERED_GROUP_ID
      if (profile.operId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profile.operId)) {
        try {
          const group = await getOperGroup(profile.operId, token)
          if (group?.id) targetGroupId = group.id
        } catch {
          // fallback to operId
        }
      }
      setChat(await createChat(input, token, targetGroupId))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось создать чат')
    } finally {
      setBusy(false)
    }
  }

  async function handleCloseChat() {
    if (!chat?.id) return
    setBusy(true)
    setError('')
    setShowCloseConfirm(false)
    try {
      await closeChat(chat.id, token)
      setChat((prev) =>
        prev
          ? { ...prev, is_open: false, closed_at: prev.closed_at ?? new Date().toISOString() }
          : null,
      )
      void getChat(chat.id, token)
        .then((latestChat) => {
          if (latestChat) setChat(latestChat)
        })
        .catch(() => {})
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось закрыть чат')
    } finally {
      setBusy(false)
    }
  }

  async function handleSend() {
    if (!token || !chat?.id || chat.is_open === false) return
    const trimmed = text.trim()
    if (!trimmed && files.length === 0) return

    // Optimistic UI: show message immediately
    const tempId = `temp-${Date.now()}`
    const pendingMessage: Message = {
      id: tempId,
      text: trimmed,
      date: new Date().toISOString(),
      isSupport: false,
      isSending: true,
    }
    setOptimisticMessages((prev) => [...prev, pendingMessage])

    const filesToSend = [...files]
    setText('')
    setFiles([])
    setBusy(true)
    setError('')

    try {
      await sendMessage(chat.id, trimmed, token, filesToSend)
      const latestChat = await getChat(chat.id, token)
      setChat(latestChat)
      setOptimisticMessages([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось отправить сообщение')
      // Remove failed optimistic message and restore unsent draft
      setOptimisticMessages((prev) => prev.filter((m) => m.id !== tempId))
      setText((current) => (current ? current : trimmed))
      setFiles((current) => (current.length > 0 ? current : filesToSend))
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    if (token) {
      try {
        await logout(token)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Не удалось завершить сессию')
        return
      }
    }
    setToken(null)
    setChat(null)
    setText('')
    setFiles([])
    setPreviewFile(null)
    setShowCloseConfirm(false)
    clearStoredSession()
    if (sessionAuthMode === 'unregistered') {
      window.location.assign(unregisteredPath)
      return
    }
    if (sessionAuthMode === 'external') {
      const targetOrigin = allowedHostOrigin || '*'
      window.parent.postMessage({ type: logoutMessageType }, targetOrigin)
      if (window.opener && window.opener !== window) {
        window.opener.postMessage({ type: logoutMessageType }, targetOrigin)
        window.close()
      }
    }
  }

  if (!token) {
    return (
      <main className="shell">
        <section className="card auth-card">
          <div className="brand">
            <span className="brand-mark">?</span>
            <span>Helpdesk</span>
          </div>
          <p className="eyebrow">Клиентская поддержка</p>
          <h1>Чем можем помочь?</h1>
          <p className="muted">
            Ожидаем авторизацию от внешнего приложения. Можно также войти вручную.
          </p>
          <form onSubmit={handleLogin} className="stack">
            <label>
              Имя
              <input
                required
                value={profile.name}
                onChange={(e) => updateProfile('name', e.target.value)}
                placeholder="Ваше имя"
              />
            </label>
            <label>
              Логин
              <input
                required
                value={profile.login}
                onChange={(e) => updateProfile('login', e.target.value)}
                placeholder="Логин во внешнем приложении"
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={profile.email}
                onChange={(e) => updateProfile('email', e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <label>
              ID оператора
              <input
                required
                value={profile.operId}
                onChange={(e) => updateProfile('operId', e.target.value)}
              />
            </label>
            <label>
              Пароль
              <input
                required
                type="password"
                value={profile.password}
                onChange={(e) => updateProfile('password', e.target.value)}
              />
            </label>
            <label>
              Проверочный токен
              <input
                required
                value={profile.token}
                onChange={(e) => updateProfile('token', e.target.value)}
              />
            </label>
            {error && <p className="error">{error}</p>}
            <button disabled={busy}>{busy ? 'Подключение…' : 'Открыть поддержку'}</button>
          </form>
          <p className="footnote">JWT хранится только в памяти текущей вкладки.</p>
        </section>
      </main>
    )
  }

  return (
    <main className="shell">
      <section className="widget card">
        <ChatHeader
          chat={chat}
          connectionStatus={connectionStatus}
          notificationError={notificationError}
          busy={busy}
          onOpenCloseConfirm={() => setShowCloseConfirm(true)}
          onLogout={handleLogout}
        />

        {!chat ? (
          <div className="empty">
            <div className="empty-icon">✦</div>
            <h2>Новый чат</h2>
            <p className="muted">Создайте обращение, и специалист ответит в этом окне.</p>
            {error && <p className="error">{error}</p>}
            <form onSubmit={handleCreateChat}>
              <button disabled={busy}>{busy ? 'Создание…' : 'Создать чат'}</button>
            </form>
          </div>
        ) : (
          <>
            <MessageList
              messages={messages}
              token={token}
              disabled={chat.is_open === false}
              onPreviewFile={(f) => setPreviewFile(f)}
              onDropFiles={handleAddFiles}
            />

            {error && <p className="error inline">{error}</p>}

            {chat.is_open !== false ? (
              <MessageComposer
                text={text}
                files={files}
                busy={busy}
                onChangeText={setText}
                onAddFiles={handleAddFiles}
                onRemoveFile={(idx) => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                onSend={handleSend}
              />
            ) : (
              <ChatRatingBox
                key={chat.id}
                chat={chat}
                onRated={(updatedChat) => {
                  setChat((prev) => mergeChat(prev, updatedChat))
                }}
                onReloadChat={async () => {
                  if (!chat.id) return
                  try {
                    const latestChat = await getChat(chat.id, token)
                    if (latestChat) setChat(latestChat)
                  } catch {
                    // Fallback state already shown in ChatRatingBox
                  }
                }}
              />
            )}
          </>
        )}
      </section>

      {previewFile && (
        <FilePreviewModal
          file={previewFile}
          token={token}
          onClose={() => setPreviewFile(null)}
        />
      )}

      {showCloseConfirm && (
        <ConfirmModal
          title="Завершить обращение?"
          message="Вы уверены, что хотите закрыть текущий чат? После закрытия отправка новых сообщений будет заблокирована."
          confirmText="Да, закрыть чат"
          cancelText="Отмена"
          danger
          onConfirm={() => void handleCloseChat()}
          onCancel={() => setShowCloseConfirm(false)}
        />
      )}
    </main>
  )
}
