// @ts-ignore
import dappledScript from "./scripts/dappled.inline"
import { QuartzComponent, QuartzComponentConstructor } from "./types"

const Dappled: QuartzComponent = () => {
  return <div class="dappled-scene" aria-hidden="true" />
}

Dappled.afterDOMLoaded = dappledScript

export default (() => Dappled) satisfies QuartzComponentConstructor
