import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { FullSlug, resolveRelative, slugTag } from "../util/path"
import { classNames } from "../util/lang"

const AllTags: QuartzComponent = ({ allFiles, fileData, displayClass }: QuartzComponentProps) => {
  const counts = new Map<string, number>()
  for (const file of allFiles) {
    for (const tag of file.frontmatter?.tags ?? []) {
      counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  if (tags.length === 0) return null
  return (
    <div class={classNames(displayClass, "all-tags")}>
      <h3>Tags</h3>
      <ul>
        {tags.map(([tag, count]) => {
          const dest = resolveRelative(fileData.slug!, `tags/${slugTag(tag)}` as FullSlug)
          return (
            <li>
              <a href={dest} class="internal tag-link">
                {tag}
              </a>
              <span class="tag-count">{count}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

export default (() => AllTags) satisfies QuartzComponentConstructor
