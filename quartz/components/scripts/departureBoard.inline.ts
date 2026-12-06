const mqDesktop = window.matchMedia("(min-width: 800px)")
const syncCollapsibles = () => {
  for (const d of document.querySelectorAll<HTMLDetailsElement>("details.collapsible-section")) {
    d.open = mqDesktop.matches
  }
}
mqDesktop.addEventListener("change", syncCollapsibles)

document.addEventListener("nav", () => {
  // 桌面展开 / 移动端折叠
  syncCollapsibles()

  // sidebar lists: fade only when actually scrollable (paginated lists only)
  for (const ul of document.querySelectorAll<HTMLElement>(
    ".sidebar .recent-notes:has(> p) ul.recent-ul",
  )) {
    ul.classList.toggle("has-more", ul.scrollHeight > ul.clientHeight + 4)
  }

  const board = document.querySelector("[data-departure-board]") as HTMLElement | null
  if (!board || board.dataset.init === "true") return
  board.dataset.init = "true"

  const clockEl = board.querySelector("[data-db-clock]") as HTMLElement | null
  const screenEl = board.querySelector("[data-db-screen]") as HTMLElement | null
  const statusEl = board.querySelector("[data-db-status]") as HTMLElement | null
  if (!clockEl || !screenEl || !statusEl) return

  const pad = (n: number) => String(n).padStart(2, "0")
  const fmtHM = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const fmtHMS = (d: Date) => `${fmtHM(d)}:${pad(d.getSeconds())}`
  const arrivedAt = new Date()

  screenEl.innerHTML = `
    <div class="db-section">
      <div class="db-section-label">ARRIVALS&nbsp;到达</div>
      <ol class="db-rows">
        <li class="db-row is-me is-new" style="--db-i:0">
          <i class="db-chip"></i>
          <span class="db-name">YOU&nbsp;你</span>
          <span class="db-leader"></span>
          <span class="db-time">ARR ${fmtHM(arrivedAt)}</span>
        </li>
      </ol>
    </div>
    <div class="db-section">
      <div class="db-section-label">DEPARTURES&nbsp;出港</div>
      <ol class="db-rows">
        <li class="db-row is-note is-new" style="--db-i:1">NO DEPARTURES YET. 目前尚无出发航班</li>
      </ol>
    </div>`
  statusEl.textContent = "1 AT STOP"
  board.dataset.state = "live"

  const tick = () => {
    clockEl.textContent = fmtHMS(new Date())
  }
  tick()
  const timer = window.setInterval(tick, 1000)
  window.addCleanup(() => window.clearInterval(timer))
})
