import { useEffect, useRef, useState } from 'react'
import { chatWebSocketUrl, connectionsWebSocketUrl } from '../api'
import type { Chat, Message } from '../api'
import { notifyUnreadMessage } from '../utils/sound'

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected'

function isChatPayload(data: unknown): data is Chat {
  return typeof data === 'object' && data !== null && 'is_open' in data
}

export function useChatWebSocket({
  chatId,
  onRefreshChat,
  onChatUpdated,
  onNewMessage,
  onError,
}: {
  chatId?: string
  onRefreshChat: () => void
  onChatUpdated?: (chatUpdate: Partial<Chat>) => void
  onNewMessage?: (message: Message) => void
  onError: (err: string) => void
}): ConnectionStatus {
  const [internalStatus, setInternalStatus] = useState<ConnectionStatus>(() =>
    chatId && typeof navigator !== 'undefined' && navigator.onLine
      ? 'connecting'
      : 'disconnected',
  )
  const onRefreshRef = useRef(onRefreshChat)
  const onChatUpdatedRef = useRef(onChatUpdated)
  const onNewMsgRef = useRef(onNewMessage)
  const onErrorRef = useRef(onError)

  useEffect(() => {
    onRefreshRef.current = onRefreshChat
    onChatUpdatedRef.current = onChatUpdated
    onNewMsgRef.current = onNewMessage
    onErrorRef.current = onError
  })

  useEffect(() => {
    if (!chatId) return

    let messageSocket: WebSocket | null = null
    let connectionSocket: WebSocket | null = null
    let reconnectTimer: number | undefined
    let stopped = false

    const connect = () => {
      if (stopped) return

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setInternalStatus('disconnected')
        return
      }

      setInternalStatus('connecting')

      // 1. Messages socket
      try {
        messageSocket = new WebSocket(chatWebSocketUrl(chatId))
        messageSocket.onopen = () => {
          if (!stopped) setInternalStatus('connected')
        }
        messageSocket.onmessage = (event) => {
          try {
            const update = JSON.parse(event.data) as {
              data?: Message | Chat
              event?: string
              path?: string
            }
            if (update.path?.includes(chatId) || update.path?.startsWith('/chats')) {
              if (isChatPayload(update.data)) {
                onChatUpdatedRef.current?.(update.data)
              } else {
                if (update.data && (update.data.isSupport || update.data.is_support)) {
                  notifyUnreadMessage()
                }
                if (update.data && update.data.text && onNewMsgRef.current) {
                  onNewMsgRef.current(update.data)
                }
              }
              onRefreshRef.current()
            }
          } catch {
            onErrorRef.current('Получено некорректное сообщение WebSocket.')
          }
        }

        messageSocket.onclose = () => {
          if (!stopped) {
            setInternalStatus('connecting')
            reconnectTimer = window.setTimeout(connect, 5000)
          } else {
            setInternalStatus('disconnected')
          }
        }

        messageSocket.onerror = () => {
          messageSocket?.close()
        }
      } catch {
        setInternalStatus('connecting')
      }

      // 2. Connections socket
      try {
        connectionSocket = new WebSocket(connectionsWebSocketUrl(chatId))
        connectionSocket.onmessage = () => {
          onRefreshRef.current()
        }
        connectionSocket.onerror = () => {
          connectionSocket?.close()
        }
      } catch {
        // optional connection channel
      }
    }

    const handleOnline = () => {
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      connect()
    }
    const handleOffline = () => {
      setInternalStatus('disconnected')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    connect()

    return () => {
      stopped = true
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      if (reconnectTimer) window.clearTimeout(reconnectTimer)
      messageSocket?.close()
      connectionSocket?.close()
      setInternalStatus('disconnected')
    }
  }, [chatId])

  return !chatId ? 'disconnected' : internalStatus
}
