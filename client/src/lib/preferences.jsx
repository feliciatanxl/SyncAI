import { useCallback, useEffect, useMemo, useState } from 'react'
import { createDarkTheme, createLightTheme } from '@fluentui/react-components'
import { LANGUAGES, STRINGS } from './strings.js'
import { PreferencesContext, TEXT_SIZES } from './i18n.js'

const SYNCAI_BRAND = {
  10: '#041220',
  20: '#0A233C',
  30: '#103357',
  40: '#17324D',
  50: '#144472',
  60: '#0A4B86',
  70: '#0B5AA1',
  80: '#0F6CBD',
  90: '#247FD1',
  100: '#4BA0E8',
  110: '#6EB4EE',
  120: '#94C9F4',
  130: '#B8DCF8',
  140: '#D8ECFC',
  150: '#EFF6FC',
  160: '#F7FBFE',
}

const syncLightTheme = {
  ...createLightTheme(SYNCAI_BRAND),
  colorNeutralForeground3: '#546173',
  colorNeutralForeground3Hover: '#475569',
  colorNeutralForeground3Pressed: '#334155',
  colorNeutralForeground3Selected: '#475569',
  colorNeutralForeground4: '#546173',
  fontFamilyBase: '"Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace: '"Cascadia Mono", "Consolas", ui-monospace, SFMono-Regular, monospace',
}
const syncDarkTheme = {
  ...createDarkTheme(SYNCAI_BRAND),
  fontFamilyBase: '"Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif',
  fontFamilyMonospace: '"Cascadia Mono", "Consolas", ui-monospace, SFMono-Regular, monospace',
}

const DEFAULTS = { textSize: 'standard', language: 'en', appearance: 'system' }
const STORAGE_KEY = 'syncai.preferences'

// Per-device convenience only, so a blocked or empty storage simply falls back to the defaults.
function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
    return {
      textSize: saved.textSize in TEXT_SIZES ? saved.textSize : DEFAULTS.textSize,
      language: saved.language in STRINGS ? saved.language : DEFAULTS.language,
      appearance: ['system', 'light', 'dark'].includes(saved.appearance) ? saved.appearance : DEFAULTS.appearance,
    }
  } catch {
    return DEFAULTS
  }
}

// Fluent sizes its components in px, so its font tokens are scaled alongside the page's rem-based text.
function scaledTheme(base, scale) {
  if (scale === 1) return base
  const theme = { ...base }
  for (const [key, value] of Object.entries(base)) {
    if ((key.startsWith('fontSize') || key.startsWith('lineHeight')) && typeof value === 'string' && value.endsWith('px')) {
      theme[key] = `${Math.round(parseFloat(value) * scale)}px`
    }
  }
  return theme
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)')

function useSystemDark() {
  const [dark, setDark] = useState(darkQuery.matches)
  useEffect(() => {
    const onChange = (e) => setDark(e.matches)
    darkQuery.addEventListener('change', onChange)
    return () => darkQuery.removeEventListener('change', onChange)
  }, [])
  return dark
}

export function PreferencesProvider({ children }) {
  const [prefs, setPrefs] = useState(loadSaved)
  const systemDark = useSystemDark()
  const dark = prefs.appearance === 'dark' || (prefs.appearance === 'system' && systemDark)
  const scale = TEXT_SIZES[prefs.textSize]

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)) } catch { /* storage blocked: keep in memory */ }
    const root = document.documentElement
    root.lang = LANGUAGES[prefs.language].locale
    root.style.fontSize = `${scale * 100}%`
    root.style.colorScheme = dark ? 'dark' : 'light'
    root.dataset.theme = dark ? 'dark' : 'light'
  }, [prefs, scale, dark])

  const update = useCallback((patch) => setPrefs((p) => ({ ...p, ...patch })), [])
  const reset = useCallback(() => setPrefs(DEFAULTS), [])
  const theme = useMemo(() => scaledTheme(dark ? syncDarkTheme : syncLightTheme, scale), [dark, scale])
  const value = useMemo(() => ({ ...prefs, update, reset, theme }), [prefs, update, reset, theme])

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>
}
