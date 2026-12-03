import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import {
  createChat,
  getGroups,
  loginUnregistered,
  UNREGISTERED_GROUP_ID,
} from '../api'
import type { Chat, Group, UnregisteredAuthInput } from '../api'

const allowedHostOrigin = import.meta.env.VITE_HOST_ORIGIN ?? ''

export function UnregisteredLoginForm({
  onAuthorized,
}: {
  onAuthorized: (data: { token: string; chat: Chat; profile: UnregisteredAuthInput }) => void
}) {
  const [profile, setProfile] = useState<UnregisteredAuthInput>({
    name: '',
    email: '',
    phone: '',
  })
  const [groups, setGroups] = useState<Group[]>([])
  const [selectedGroupId, setSelectedGroupId] = useState<string>(UNREGISTERED_GROUP_ID)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    getGroups()
      .then((loadedGroups) => {
        if (!cancelled && loadedGroups && loadedGroups.length > 0) {
          setGroups(loadedGroups)
          setSelectedGroupId(loadedGroups[0].id)
        }
      })
      .catch(() => {
        // Fallback to default UNREGISTERED_GROUP_ID silently
      })
    return () => {
      cancelled = true
    }
  }, [])

  function updateProfile(field: keyof UnregisteredAuthInput, value: string) {
    setProfile((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const token = await loginUnregistered(profile)
      const chat = await createChat(
        {
          name: profile.name,
          login: profile.email,
          email: profile.email,
          phone: profile.phone,
          message: 'Новый запрос в поддержку',
        },
        token,
        selectedGroupId,
      )
      onAuthorized({ token, chat, profile })
      window.opener?.postMessage(
        { type: 'helpdesk-unregistered-auth', payload: { token } },
        allowedHostOrigin || '*',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Не удалось войти')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="shell">
      <section className="card auth-card">
        <div className="brand">
          <span className="brand-mark">?</span>
          <span>Helpdesk</span>
        </div>
        <p className="eyebrow">Гостевой доступ</p>
        <h1>Войти в поддержку</h1>
        <form onSubmit={handleSubmit} className="stack">
          <label>
            Имя
            <input
              required
              value={profile.name}
              onChange={(e) => updateProfile('name', e.target.value)}
              placeholder="Как к вам обращаться"
            />
          </label>
          <label>
            Email
            <input
              required
              type="email"
              value={profile.email}
              onChange={(e) => updateProfile('email', e.target.value)}
              placeholder="name@example.com"
            />
          </label>
          <label>
            Телефон
            <input
              required
              value={profile.phone}
              onChange={(e) => updateProfile('phone', e.target.value)}
              placeholder="+7 (999) 000-00-00"
            />
          </label>
          {groups.length > 0 && (
            <label>
              Тема обращения
              <select
                value={selectedGroupId}
                onChange={(e) => setSelectedGroupId(e.target.value)}
                className="select-input"
              >
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {error && <p className="error">{error}</p>}
          <button disabled={busy}>{busy ? 'Авторизация…' : 'Войти'}</button>
        </form>
        <p className="footnote">JWT хранится только в памяти текущей страницы.</p>
      </section>
    </main>
  )
}
