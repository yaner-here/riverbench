import { routes } from '../routes.ts'

const gameModes = [
  { id: 'competitive', title: 'Competitive', description: '排位单挑', mark: '♠' },
  { id: 'casual', title: 'Casual', description: '休闲单挑', mark: '♣' },
  { id: 'friends', title: 'Play With Friends', description: '好友房', mark: '♦' },
] as const

export function WorkbenchPlay() {
  return () => (
    <>
      <div class="rwp-play-toolbar" aria-label="对局记录">
        <button type="button" disabled aria-describedby="play-offline-note">
          Leaderboard
        </button>
        <a
          href={routes.practice.section.href({ section: 'sessions' })}
          aria-label="Match History：本地训练会话"
        >
          <span>Match History</span>
          <small>本地训练会话</small>
        </a>
      </div>
      <div class="rwp-play-intro">
        <span class="rwp-play-emblem" aria-hidden="true">
          ♠
        </span>
        <h1>对局大厅</h1>
        <p id="play-offline-note">此版本仅供离线训练，不提供在线匹配、好友房或排行榜。</p>
      </div>
      <div class="rwp-play-controls">
        <fieldset class="rwp-play-modes" aria-describedby="play-offline-note">
          <legend class="visually-hidden">查看对局模式</legend>
          {gameModes.map(({ id, title, description, mark }, index) => (
            <label key={id} class={'rwp-play-mode rwp-play-mode-' + id}>
              <input type="radio" name="play-mode" value={id} checked={index === 0} />
              <span class="rwp-play-option">
                <span class="rwp-play-table" aria-hidden="true">
                  <span class="rwp-play-table-outline">
                    <i></i>
                    <b>{mark}</b>
                    <i></i>
                  </span>
                </span>
                <span class="rwp-play-mode-copy">
                  <strong>{title}</strong>
                  <small>{description} · 离线不可用</small>
                </span>
                <span class="rwp-play-indicator" aria-hidden="true"></span>
              </span>
            </label>
          ))}
        </fieldset>
        <a
          class="rwp-play-start"
          href={routes.practice.section.href({ section: 'trainer' })}
        >
          <span>开始本地训练</span>
          <span aria-hidden="true">→</span>
        </a>
      </div>
    </>
  )
}
