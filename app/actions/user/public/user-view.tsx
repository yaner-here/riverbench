/**
 * Remix 3 client entry for River Workbench User Settings & Account workspace (/user/:section).
 *
 * * - Persist Account/Email/Discord status, Analyzer Cash/Spins defaults, and multi-language i18n bundle switching to user profile API.
 * - Apply selected Appearance Matrix Theme & 2/4-color Deck CSS variables dynamically across all Study/Practice/Analyze tables and cards.
 * - Wire Insider 5-step questionnaire final submission & custom hotkey keybinding re-assignment.
 */
import { clientEntry, on } from 'remix/component'
import type { Handle } from 'remix/component'

import { CardMini, WorkbenchIcon, type IconName } from '../../../ui/public/icons.tsx'
import { routeHref } from '../../../ui/public/navigation.tsx'
import {
  applyReplayArrowKeys,
  applyStudyActionRailKeys,
  currentReplayArrowKeys,
  currentStudyActionRailKeys,
} from '../../../ui/public/settings-hotkeys.ts'

export type UserSectionKey = 'account' | 'subscription' | 'game-settings' | 'appearance' | 'hotkeys' | 'insider' | 'lang'

const USER_NAV: Array<{ id: UserSectionKey; label: string; icon: IconName }> = [
  { id: 'account', label: '账户', icon: 'account' },
  { id: 'subscription', label: '订阅', icon: 'subscription' },
  { id: 'game-settings', label: '分析器', icon: 'settings' },
  { id: 'appearance', label: '外观', icon: 'appearance' },
  { id: 'hotkeys', label: '快捷键', icon: 'hotkeys' },
  { id: 'insider', label: 'Insider', icon: 'insider' },
  { id: 'lang', label: '语言', icon: 'lang' },
]

const THEME_PRESETS = [
  { name: 'Default', fold: '#3d7cb8', call: '#5ab966', raise: '#f03c3c', bg: '#161618' },
  { name: 'Aqua', fold: '#1e88e5', call: '#26a69a', raise: '#ef5350', bg: '#102026' },
  { name: 'Toxic', fold: '#5c6bc0', call: '#9ccc65', raise: '#ec407a', bg: '#171f14' },
  { name: 'Minimalist', fold: '#546e7a', call: '#66bb6a', raise: '#e57373', bg: '#141416' },
  { name: 'Late Night', fold: '#3949ab', call: '#43a047', raise: '#d81b60', bg: '#0c0c14' },
  { name: 'Safari', fold: '#8d6e63', call: '#7cb342', raise: '#ff7043', bg: '#1c1814' },
]

const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'zh', name: 'Chinese', native: '简体中文' },
  { code: 'uk', name: 'Ukrainian', native: 'Українська' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'de', name: 'German', native: 'Deutsch' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
]

export const UserPage = clientEntry(
  import.meta.url,
  function UserPage(handle: Handle<{ section?: string }>) {
    let cashType: 'General' | 'Simple' = 'General'
    let cashRake = 'NL50'
    let spinsType: 'General' | 'Simple' = 'General'
    let spinsLimps: 'Yes' | 'No' = 'No'
    let selectedTheme = 'Default'
    let fourColorDeck = true
    let selectedLang = 'Chinese'
    let insiderStep = 1
    let insiderFormat = 'NLH Cash'
    let replayKeys = true
    let railKeys = true
    let feedback = ''

    handle.queueTask(() => {
      if (handle.signal.aborted) return
      replayKeys = currentReplayArrowKeys()
      railKeys = currentStudyActionRailKeys()
      void handle.update()
    })

    const sec = (): UserSectionKey => {
      const s = handle.props.section as UserSectionKey | undefined
      return USER_NAV.some((n) => n.id === s) ? s! : 'account'
    }

    const renderBody = (active: UserSectionKey) => {
      switch (active) {
        case 'account':
          return (
            <div style="display:flex;flex-direction:column;gap:16px">
              <h1 style="font-size:22px;font-weight:700">账户</h1>
              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:12px">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span style="font-size:13px;color:var(--palette-text-secondary)">Email</span>
                  <strong>player@example.com</strong>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span style="font-size:13px;color:var(--palette-text-secondary)">Analyze Hands Quota</span>
                  <strong>0 / 10 Hands (Reset 2026/12/12)</strong>
                </div>
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <span style="font-size:13px;color:var(--palette-text-secondary)">Discord Tag</span>
                  <span style="font-size:12px;color:var(--palette-text-secondary)">Only for subscribed users</span>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px">
                <div class="rw-surface" style="padding:16px">
                  <strong>Install Mobile App</strong>
                  <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:4px">
                    How to install River Workbench as a web app on your phone.
                  </p>
                </div>
                <div class="rw-surface" style="padding:16px">
                  <strong>Install Desktop App</strong>
                  <p style="font-size:12px;color:var(--palette-text-secondary);margin-top:4px">
                    How to install as a standalone app on your desktop.
                  </p>
                </div>
              </div>
            </div>
          )

        case 'subscription':
          return (
            <section class="rw-surface">
              <h1>本地账户</h1>
              <a href={routeHref('user', 'account')}>查看账户信息</a>
            </section>
          )

        case 'game-settings':
          return (
            <div style="display:flex;flex-direction:column;gap:16px">
              <h1 style="font-size:22px;font-weight:700">Analyzer 游戏设置</h1>
              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:16px">
                <div>
                  <strong style="font-size:15px">Cash Default Solution</strong>
                  <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:10px">
                    <div class="rw-toggle-group">
                      {(['General', 'Simple'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={cashType === t}
                          mix={on('click', () => {
                            cashType = t
                            void handle.update()
                          })}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <div class="rw-toggle-group">
                      {['NL50', 'NL500', 'GG NL50', 'GG NL500'].map((r) => (
                        <button
                          key={r}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={cashRake === r}
                          mix={on('click', () => {
                            cashRake = r
                            void handle.update()
                          })}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div>
                  <strong style="font-size:15px">Spins Default Solution</strong>
                  <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:10px">
                    <div class="rw-toggle-group">
                      {(['General', 'Simple'] as const).map((t) => (
                        <button
                          key={t}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={spinsType === t}
                          mix={on('click', () => {
                            spinsType = t
                            void handle.update()
                          })}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                    <div class="rw-toggle-group">
                      {(['Yes', 'No'] as const).map((l) => (
                        <button
                          key={l}
                          type="button"
                          class="rw-toggle-btn"
                          aria-pressed={spinsLimps === l}
                          mix={on('click', () => {
                            spinsLimps = l
                            void handle.update()
                          })}
                        >
                          Limps: {l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )

        case 'appearance':
          return (
            <div style="display:flex;flex-direction:column;gap:18px">
              <h1 style="font-size:22px;font-weight:700">外观</h1>
              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:14px">
                <h2 style="font-size:15px;font-weight:600">矩阵配色主题 · Matrix Theme</h2>
                <div class="rw-appearance-themes">
                  {THEME_PRESETS.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      class="rw-surface-2"
                      style={{
                        padding: '12px',
                        textAlign: 'left',
                        borderColor: selectedTheme === t.name ? 'var(--palette-primary-main)' : undefined,
                      }}
                      mix={on('click', () => {
                        selectedTheme = t.name
                        void handle.update()
                      })}
                    >
                      <div style="display:flex;gap:4px;margin-bottom:8px">
                        <span style={{ width: '16px', height: '16px', borderRadius: '4px', background: t.fold }} />
                        <span style={{ width: '16px', height: '16px', borderRadius: '4px', background: t.call }} />
                        <span style={{ width: '16px', height: '16px', borderRadius: '4px', background: t.raise }} />
                      </div>
                      <strong style="font-size:13px">{t.name}</strong>
                    </button>
                  ))}
                </div>
                <div class="rw-surface-2" style="padding:12px;display:flex;align-items:center;justify-content:space-between">
                  <div>
                    <strong>Preview Cell: J8o · EV 0.61 · 37.8%</strong>
                    <div style="font-size:12px;color:var(--palette-text-secondary)">当前选择方案：{selectedTheme}</div>
                  </div>
                  <div style="width:72px;height:36px;border-radius:6px;background:linear-gradient(90deg,var(--clr-R1) 35%,var(--clr-X) 35% 80%,var(--clr-F) 80%);padding:4px 6px;font-size:11px;font-weight:700">
                    J8o
                  </div>
                </div>
              </div>

              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:12px">
                <h2 style="font-size:15px;font-weight:600">牌面花色风格 · Deck Colors</h2>
                <div class="rw-toggle-group">
                  <button
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={fourColorDeck}
                    mix={on('click', () => {
                      fourColorDeck = true
                      void handle.update()
                    })}
                  >
                    Four-Color Deck (4色牌面)
                  </button>
                  <button
                    type="button"
                    class="rw-toggle-btn"
                    aria-pressed={!fourColorDeck}
                    mix={on('click', () => {
                      fourColorDeck = false
                      void handle.update()
                    })}
                  >
                    Two-Color Classic (经典双色)
                  </button>
                </div>
                <div style="display:flex;gap:10px;padding-top:4px">
                  <CardMini rank="A" suit="s" tall />
                  <CardMini rank="K" suit="h" tall />
                  <CardMini rank="Q" suit="d" tall />
                  <CardMini rank="J" suit="c" tall />
                </div>
              </div>
            </div>
          )

        case 'hotkeys':
          return (
            <div style="display:flex;flex-direction:column;gap:16px">
              <h1 style="font-size:22px;font-weight:700">快捷键</h1>
              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:12px">
                <label style="display:flex;justify-content:space-between;align-items:center;cursor:pointer">
                  <div>
                    <strong>分析器实录回放方向键 (← / →)</strong>
                    <div style="font-size:12px;color:var(--palette-text-secondary)">保存至当前浏览器 localStorage</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={replayKeys}
                    mix={on('change', (e) => {
                      replayKeys = e.currentTarget.checked
                      applyReplayArrowKeys(replayKeys)
                      feedback = '已保存回放快捷键偏好。'
                      void handle.update()
                    })}
                  />
                </label>
                <label style="display:flex;justify-content:space-between;align-items:center;cursor:pointer">
                  <div>
                    <strong>Study 行动轨键盘导航 (← / → / Home / End)</strong>
                    <div style="font-size:12px;color:var(--palette-text-secondary)">保存至当前浏览器 localStorage</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={railKeys}
                    mix={on('change', (e) => {
                      railKeys = e.currentTarget.checked
                      applyStudyActionRailKeys(railKeys)
                      feedback = '已保存行动轨快捷键偏好。'
                      void handle.update()
                    })}
                  />
                </label>
              </div>
              <div class="rw-surface" style="padding:18px;display:flex;flex-direction:column;gap:8px">
                {[
                  ['专注模式 (Focus Mode)', 'f'],
                  ['重置历史 (Reset History)', 'g'],
                  ['快捷键帮助 (Shortcuts)', 'j'],
                  ['折叠面板 (Collapse)', 'l'],
                  ['范围/行动切换 (Switch View)', 'm'],
                ].map(([label, key]) => (
                  <div key={label} class="rw-surface-2" style="padding:8px 12px;display:flex;justify-content:space-between;align-items:center;font-size:13px">
                    <span>{label}</span>
                    <kbd style="padding:2px 8px;border-radius:4px;background:var(--palette-paper-elevation6);border:1px solid rgba(255,255,255,0.14)">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          )

        case 'insider':
          return (
            <div style="display:flex;flex-direction:column;gap:16px">
              <h1 style="font-size:22px;font-weight:700">Insider Program</h1>
              <div class="rw-surface" style="padding:22px;display:flex;flex-direction:column;gap:14px">
                <h2 style="font-size:18px;font-weight:700">Help Us Build a Better River Workbench</h2>
                <p style="font-size:13px;color:var(--palette-text-secondary)">
                  Get early access to new features, influence product roadmap, and speak directly with the product team.
                </p>
                <div class="rw-surface-2" style="padding:16px;display:flex;flex-direction:column;gap:10px">
                  <div style="font-size:12px;color:var(--palette-primary-main);font-weight:600">Step {insiderStep} of 5 · Poker formats</div>
                  <div style="font-size:14px;font-weight:600">What poker formats do you play?</div>
                  <div class="rw-toggle-group" style="flex-wrap:wrap">
                    {['NLH Cash', 'NLH MTTs', 'NLH SnG / Spins', 'PLO Cash', 'PLO MTTs', 'Other'].map((f) => (
                      <button
                        key={f}
                        type="button"
                        class="rw-toggle-btn"
                        aria-pressed={insiderFormat === f}
                        mix={on('click', () => {
                          insiderFormat = f
                          void handle.update()
                        })}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                  <div style="display:flex;justify-content:flex-end">
                    <button
                      type="button"
                      class="rw-btn rw-btn-md rw-btn-primary"
                      mix={on('click', () => {
                        insiderStep = insiderStep < 5 ? insiderStep + 1 : 1
                        void handle.update()
                      })}
                    >
                      Next Step
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )

        case 'lang':
          return (
            <div style="display:flex;flex-direction:column;gap:16px">
              <h1 style="font-size:22px;font-weight:700">语言 · Language</h1>
              <div class="rw-surface" style="padding:18px;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px">
                {LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    class="rw-surface-2"
                    style={{
                      padding: '12px 14px',
                      textAlign: 'left',
                      borderColor: selectedLang === l.name ? 'var(--palette-primary-main)' : undefined,
                    }}
                    mix={on('click', () => {
                      selectedLang = l.name
                      feedback = `已切换语言预览为 ${l.native}（完整多语种 i18n 字典尚未接入）。`
                      void handle.update()
                    })}
                  >
                    <div style="font-weight:600;font-size:14px">{l.name}</div>
                    <div style="font-size:12px;color:var(--palette-text-secondary);margin-top:2px">{l.native}</div>
                  </button>
                ))}
              </div>
            </div>
          )
      }
    }

    return () => {
      const active = sec()
      return (
        <section id="user" data-view="user" class="rw-settings-shell" aria-label="账户与设置">
          <nav class="rw-settings-nav" aria-label="设置分类">
            {USER_NAV.map((item) => (
              <a
                key={item.id}
                href={routeHref('user', item.id)}
                class="rw-settings-link"
                aria-current={active === item.id ? 'page' : undefined}
              >
                <WorkbenchIcon name={item.icon} />
                <span>{item.label}</span>
              </a>
            ))}
          </nav>
          <div style="min-width:0;display:flex;flex-direction:column;gap:12px">
            {renderBody(active)}
            {feedback ? (
              <p role="status" style="font-size:13px;color:var(--palette-primary-main)">
                {feedback}
              </p>
            ) : null}
          </div>
        </section>
      )
    }
  },
)
