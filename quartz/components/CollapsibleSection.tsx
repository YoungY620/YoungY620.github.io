import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"

type Options = {
  title: string
  inner: QuartzComponent
}

// 把侧栏组件包进 <details>：桌面端默认展开，移动端默认折叠（JS 同步 open 状态）
export default ((opts: Options) => {
  const CollapsibleSection: QuartzComponent = (props: QuartzComponentProps) => {
    return (
      <details class="collapsible-section">
        <summary>{opts.title}</summary>
        <opts.inner {...props} />
      </details>
    )
  }
  // 内层组件的样式/脚本需要透传给资源收集器，否则布局树遍历不到
  CollapsibleSection.css = opts.inner.css
  CollapsibleSection.beforeDOMLoaded = opts.inner.beforeDOMLoaded
  CollapsibleSection.afterDOMLoaded = opts.inner.afterDOMLoaded
  return CollapsibleSection
}) satisfies QuartzComponentConstructor<Options>
