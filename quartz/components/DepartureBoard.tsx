// @ts-ignore
import boardScript from "./scripts/departureBoard.inline"
import { QuartzComponent, QuartzComponentConstructor } from "./types"

const DepartureBoard: QuartzComponent = () => {
  return (
    <div class="departure-board" data-departure-board data-state="connecting" aria-live="polite">
      <div class="db-head">
        <span class="db-head-stop">youngy620.github.io</span>
        <span class="db-head-clock" data-db-clock>
          --:--:--
        </span>
      </div>
      <div class="db-screen" data-db-screen></div>
      <div class="db-foot">
        <span class="db-foot-status">
          <i class="db-lamp"></i>
          <span data-db-status></span>
        </span>
      </div>
    </div>
  )
}

DepartureBoard.afterDOMLoaded = boardScript

export default (() => DepartureBoard) satisfies QuartzComponentConstructor
