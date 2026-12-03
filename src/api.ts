export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? ''
export const BACKEND_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:9092'
export const WEBSOCKET_BASE_URL =
  import.meta.env.VITE_WEB_SOCKET_URL ||
  import.meta.env.VITE_WEBSOCKET_BASE_URL ||
  BACKEND_BASE_URL.replace(/^http/, 'ws')

export function chatWebSocketUrl(chatId: string) {
  const base = WEBSOCKET_BASE_URL.replace(/\/+$/, '')
  const chatsPath = base.endsWith('/ws') ? `${base}/chats` : `${base}/ws/chats`
  return `${chatsPath}/${encodeURIComponent(chatId)}/messages`
}

export function connectionsWebSocketUrl(chatId: string) {
  const base = WEBSOCKET_BASE_URL.replace(/\/+$/, '')
  const chatsPath = base.endsWith('/ws') ? `${base}/chats` : `${base}/ws/chats`
  return `${chatsPath}/${encodeURIComponent(chatId)}/connections`
}

export type ExternalAuthInput = {
  name: string
  login: string
  email: string
  operId: string
  password: string
  token: string
}

export type ManualAuthInput = {
  name: string
  login: string
  email: string
  operId: string
  password: string
  token: string
}

export type UnregisteredAuthInput = {
  name: string
  email: string
  phone: string
}

export type ChatCreateInput = {
  name: string
  login: string
  email?: string
  phone: string
  message: string
}

export const UNREGISTERED_GROUP_ID = '00000000-0000-0000-0000-000000000009'

export type Group = {
  id: string
  name: string
  operId?: string
}

export type TokenResponse = {
  token?: string
  access_token?: string
  type?: string
}

export type FcmTokenRegistration = {
  token: string
  device_id?: string
  device_name?: string
  platform?: string
}

export type Message = {
  id?: string
  text: string
  date?: string
  created_date?: string
  isSupport?: boolean
  is_support?: boolean
  is_read?: boolean
  isRead?: boolean
  is_delivered?: boolean
  isSending?: boolean
  files?: HelpdeskFile[]
}

export type HelpdeskFile = {
  image_url?: string
  file_url?: string
  fileUrl?: string
  file_size?: number
  original_name?: string
  mime_type?: string
}

export type ChatCategory = {
  id: string
  name: string
  is_active: boolean
  sort_order: number
}

export type ChatRateRequest = {
  rating: number
  comment?: string | null
}

export type ChatConnection = {
  id?: string
  name?: string
  role?: string
  is_online?: boolean
  messages?: Message[]
}

export type Chat = {
  id: string
  name?: string
  login?: string
  email?: string
  phone?: string
  is_open?: boolean
  is_work?: boolean
  is_active?: boolean
  unread_messages_count?: number
  created_date?: string
  category?: ChatCategory | null
  closed_at?: string | null
  csat_rating?: number | null
  csat_comment?: string | null
  csat_rated_at?: string | null
  group?: Group
  connections?: ChatConnection[]
}

export class ApiError extends Error {
  status: number
  detail: string

  constructor(status: number, message: string, detail = '') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.detail = detail
  }
}

type RequestOptions = RequestInit & { token?: string }

let onTokenRefreshedHandler: ((newToken: string) => void) | null = null
export function setOnTokenRefreshed(handler: ((newToken: string) => void) | null) {
  onTokenRefreshedHandler = handler
}

let refreshPromise: Promise<string> | null = null

function extractErrorDetail(rawText: string): string {
  const trimmed = rawText.trim()
  if (!trimmed) return ''
  try {
    const parsed = JSON.parse(trimmed) as { message?: unknown; error?: unknown; detail?: unknown }
    if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim()
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) return parsed.detail.trim()
    if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim()
  } catch {
    // Plain text response body
  }
  return trimmed
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json')
  }
  if (options.token) headers.set('Authorization', `Bearer ${options.token}`)

  let activeResponse = await fetch(`${API_BASE_URL}${path}`, { ...options, headers })

  // Auto-refresh token on 401 for authenticated endpoints (excluding auth routes)
  if (activeResponse.status === 401 && options.token && !path.startsWith('/api/auth/')) {
    try {
      if (!refreshPromise) {
        refreshPromise = refreshToken().finally(() => {
          refreshPromise = null
        })
      }
      const nextToken = await refreshPromise
      if (nextToken) {
        onTokenRefreshedHandler?.(nextToken)
        headers.set('Authorization', `Bearer ${nextToken}`)
        activeResponse = await fetch(`${API_BASE_URL}${path}`, { ...options, headers })
      }
    } catch {
      // If refresh fails, fall through to error handling
    }
  }

  if (!activeResponse.ok) {
    const rawDetail = await activeResponse.text()
    const detail = extractErrorDetail(rawDetail)
    if (activeResponse.status === 429) {
      const retryAfter = activeResponse.headers.get('Retry-After')?.trim()
      const retrySeconds = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) : null
      const rateLimitMessage = retrySeconds
        ? `Слишком много запросов. Повторите попытку через ${retrySeconds} сек.`
        : 'Слишком много запросов. Пожалуйста, подождите немного и попробуйте снова.'
      throw new ApiError(429, rateLimitMessage, detail)
    }
    throw new ApiError(activeResponse.status, detail || `Request failed (${activeResponse.status})`, detail)
  }
  const body = await activeResponse.text()
  return body ? (JSON.parse(body) as T) : (undefined as T)
}

// Kept as a separate adapter because the host app may provide different credentials.
export async function loginFromApp(input: ExternalAuthInput): Promise<string> {
  const requestBody = {
    name: input.name,
    username: input.login,
    email: input.email,
    operId: input.operId,
    password: input.password,
    token: input.token,
  }

  const result = await request<TokenResponse>('/api/auth/login_from_app', {
    method: 'POST',
    body: JSON.stringify(requestBody),
  })
  const token = result?.access_token || result?.token
  if (!token) throw new Error('Сервис авторизации не вернул JWT')
  return token
}

export async function loginUnregistered(input: UnregisteredAuthInput): Promise<string> {
  const result = await request<TokenResponse>('/api/auth/unregistered_login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  const token = result?.access_token || result?.token
  if (!token) throw new Error('Сервис авторизации не вернул JWT')
  return token
}

export async function refreshToken(): Promise<string> {
  const result = await request<TokenResponse>('/api/auth/refresh', {
    method: 'POST',
    credentials: 'include',
  })
  const token = result?.access_token || result?.token
  if (!token) throw new Error('Не удалось обновить токен')
  return token
}

export async function getGroups(token?: string | null): Promise<Group[]> {
  return request<Group[]>('/api/groups', { token: token ?? undefined })
}

export async function getOperGroup(operId: string, token?: string | null): Promise<Group> {
  return request<Group>(`/api/groups/oper?oper_id=${encodeURIComponent(operId)}`, { token: token ?? undefined })
}

export async function createChat(input: ChatCreateInput, token?: string | null, groupId?: string) {
  const targetGroupId = groupId || UNREGISTERED_GROUP_ID
  return request<Chat>(`/api/chats?groupId=${encodeURIComponent(targetGroupId)}`, {
    method: 'POST',
    token: token ?? undefined,
    body: JSON.stringify(input),
  })
}

export async function getChat(id: string, token?: string | null) {
  return request<Chat>(`/api/chats/${id}`, { token: token ?? undefined })
}

export async function getUserChats(login: string, token?: string | null) {
  return request<Chat[]>(`/api/chats/user_chats?login=${encodeURIComponent(login)}`, { token: token ?? undefined })
}

export async function sendMessage(id: string, text: string, token?: string | null, files: File[] = []) {
  const form = new FormData()
  form.append('data', new Blob([JSON.stringify({ text })], { type: 'application/json' }))
  files.forEach((file) => form.append('files', file, file.name))
  return request<void>(`/api/chats/${id}/message/client`, {
    method: 'POST',
    token: token ?? undefined,
    body: form,
  })
}

export async function closeChat(id: string, token?: string | null) {
  return request<void>(`/api/chats/${id}/close`, {
    method: 'POST',
    token: token ?? undefined,
  })
}

const inFlightRateRequests = new Map<string, Promise<Chat>>()

export async function rateChat(chatId: string, payload: ChatRateRequest): Promise<Chat> {
  if (!Number.isInteger(payload.rating) || payload.rating < 1 || payload.rating > 5) {
    throw new ApiError(400, 'Выберите оценку от 1 до 5 звёзд.')
  }

  const existingRequest = inFlightRateRequests.get(chatId)
  if (existingRequest) {
    return existingRequest
  }

  const trimmedComment = payload.comment?.trim()
  const body: ChatRateRequest = trimmedComment
    ? { rating: payload.rating, comment: trimmedComment }
    : { rating: payload.rating }

  const ratePromise = request<Chat>(`/api/chats/${encodeURIComponent(chatId)}/rate`, {
    method: 'POST',
    body: JSON.stringify(body),
  })
    .catch((cause) => {
      if (cause instanceof ApiError) {
        if (cause.status === 400) {
          throw new ApiError(
            400,
            'Не удалось отправить оценку: чат ещё открыт или указана некорректная оценка (1–5).',
            cause.detail,
          )
        }
        if (cause.status === 404) {
          throw new ApiError(404, 'Чат не найден.', cause.detail)
        }
        if (cause.status === 409) {
          throw new ApiError(409, 'Оценка уже отправлена ранее.', cause.detail)
        }
      }
      throw cause
    })
    .finally(() => {
      inFlightRateRequests.delete(chatId)
    })

  inFlightRateRequests.set(chatId, ratePromise)
  return ratePromise
}

export async function markMessageAsRead(messageId: string, token?: string | null) {
  return request<void>(`/api/messages/${encodeURIComponent(messageId)}/read`, {
    method: 'POST',
    token: token ?? undefined,
  })
}

export async function logout(token?: string | null) {
  return request<void>('/api/auth/logout', { method: 'POST', token: token ?? undefined })
}

export async function registerFcmToken(input: FcmTokenRegistration, token: string) {
  return request<void>('/api/fcm/register-token', {
    method: 'POST',
    token,
    body: JSON.stringify(input),
  })
}
