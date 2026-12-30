/*!
 * Copyright (c) 2026 DisyLab. All rights reserved.
 * Proprietary source-available software under LicenseRef-DisyLab-Proprietary.
 * Unauthorized commercial use, redistribution, white-labeling, relicensing,
 * or removal of this copyright notice is prohibited.
 * Repository: https://github.com/TyaAsh/DisyLab-Canvas
 * SPDX-FileCopyrightText: 2026 DisyLab
 * SPDX-License-Identifier: LicenseRef-DisyLab-Proprietary
 */
import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { ReactFlowProvider } from '@xyflow/react'
import App from './App'
import { DesktopWindowFrame } from './DesktopWindowFrame'
import { isDesktopApp } from './providerTransport'
import { installProductionSourceShield } from './sourceShield'
import { LanguageProvider } from './i18n/react'
import { MotionConfig } from 'framer-motion'
import { installGlassMotion } from './glassMotion'
import { initializeMaterialAppearance } from './materialAppearance'
import { initializeColorAppearance } from './colorAppearance'
import './tailwind.css'
import './styles.css'
import './theme-custom.css'
import './ui-v3.css'
import './light-theme.css'
import './model-information.css'
import './director-toolbox.css'
import './hfsy-video.css'
import './editor-responsive.css'

initializeMaterialAppearance()
initializeColorAppearance()
const disposeGlassMotion = installGlassMotion()
if (import.meta.hot) import.meta.hot.dispose(disposeGlassMotion)

try {
  localStorage.removeItem('disylab.workflow-templates.v2')
} catch {
  // Some browser privacy settings disable local storage.
}

// Chromium can emit this benign layout warning while React Flow measures a
// rapidly changing canvas. Vite treats window errors as fatal HMR overlays,
// which turns a recoverable warning into a full-screen black error layer.
window.addEventListener('error', (event) => {
  const message = event.message || (event.error instanceof Error ? event.error.message : '')
  if (/ResizeObserver loop (completed with undelivered notifications|limit exceeded)/i.test(message)) {
    event.preventDefault()
    event.stopImmediatePropagation()
  }
}, true)

installProductionSourceShield()

class AppErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('DisyLab render failed', error, info)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="grid h-full w-full place-content-center justify-items-center gap-3 bg-canvas p-8 text-center text-ink">
        <strong className="text-lg">DisyLab 加载失败</strong>
        <span className="text-[13px] text-muted">页面运行时遇到异常，请重新加载后继续。</span>
        <button
          className="min-h-[38px] rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 text-ink"
          type="button"
          onClick={() => window.location.reload()}
        >
          重新加载
        </button>
      </main>
    )
  }
}

const app = <MotionConfig reducedMotion="user"><LanguageProvider><AppErrorBoundary>
  <ReactFlowProvider>
    <App />
  </ReactFlowProvider>
</AppErrorBoundary></LanguageProvider></MotionConfig>

createRoot(document.getElementById('root')!).render(
  <StrictMode>{isDesktopApp() ? <DesktopWindowFrame>{app}</DesktopWindowFrame> : app}</StrictMode>,
)
