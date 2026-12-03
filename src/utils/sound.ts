// Web Audio API sound notification (synthesized, 0 external assets)
let audioCtx: AudioContext | null = null

export function playNotificationSound() {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) return

    if (!audioCtx || audioCtx.state === 'closed') {
      audioCtx = new AudioContextClass()
    }

    if (audioCtx.state === 'suspended') {
      void audioCtx.resume()
    }

    const now = audioCtx.currentTime
    const osc1 = audioCtx.createOscillator()
    const osc2 = audioCtx.createOscillator()
    const gainNode = audioCtx.createGain()

    // Note 1: E5 (659 Hz)
    osc1.type = 'sine'
    osc1.frequency.setValueAtTime(659, now)

    // Note 2: A5 (880 Hz) - pleasant chime interval
    osc2.type = 'sine'
    osc2.frequency.setValueAtTime(880, now + 0.08)

    gainNode.gain.setValueAtTime(0, now)
    gainNode.gain.linearRampToValueAtTime(0.12, now + 0.02)
    gainNode.gain.exponentialRampToValueAtTime(0.001, now + 0.35)

    osc1.connect(gainNode)
    osc2.connect(gainNode)
    gainNode.connect(audioCtx.destination)

    osc1.start(now)
    osc1.stop(now + 0.15)
    osc2.start(now + 0.08)
    osc2.stop(now + 0.35)
  } catch {
    // AudioContext might be blocked before first user interaction
  }
}

let titleBlinkInterval: number | undefined
const originalTitle = document.title || 'Helpdesk — поддержка'

export function notifyUnreadMessage() {
  playNotificationSound()

  if (document.hidden) {
    if (titleBlinkInterval) window.clearInterval(titleBlinkInterval)
    let showingNotice = false
    titleBlinkInterval = window.setInterval(() => {
      showingNotice = !showingNotice
      document.title = showingNotice ? '💬 (1) Новое сообщение! | Helpdesk' : originalTitle
    }, 1200)

    const clearNotice = () => {
      if (titleBlinkInterval) {
        window.clearInterval(titleBlinkInterval)
        titleBlinkInterval = undefined
      }
      document.title = originalTitle
      window.removeEventListener('focus', clearNotice)
    }

    window.addEventListener('focus', clearNotice, { once: true })
  }
}
