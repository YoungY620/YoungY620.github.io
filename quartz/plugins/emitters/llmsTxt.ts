import { QuartzEmitterPlugin } from "../types"
import { write } from "./helpers"

const SITE_URL = "https://youngy620.github.io"

function firstParagraph(text: string): string {
  for (const block of text.split(/\n\s*\n/)) {
    const line = block
      .replace(/^#+\s+.*$/gm, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
      .replace(/\s+/g, " ")
      .trim()
    if (line.length > 30) return line.length > 120 ? `${line.slice(0, 117)}…` : line
  }
  return ""
}

export const LlmsTxt: QuartzEmitterPlugin = () => ({
  name: "LlmsTxt",
  async *emit(ctx, content) {
    const posts = content
      .map(([, file]) => file)
      .filter((f) => f.data.slug?.startsWith("blog/") && f.data.slug !== "blog/index")
      .sort((a, b) => {
        const da = new Date((a.data.frontmatter?.date as string) ?? 0).getTime()
        const db = new Date((b.data.frontmatter?.date as string) ?? 0).getTime()
        return db - da
      })

    const lines: string[] = [
      "# 杨翌 (Yi Yang)",
      "",
      "> Engineer working across AI and crypto. This site is the single source of truth for Yi Yang's writing, resume, and social links. 杨翌的个人主页与博客：AI × 加密领域的工程与写作。",
      "",
      "## Pages",
      "",
      `- [Home](${SITE_URL}/): 首页，自我介绍与全部链接`,
      `- [About](${SITE_URL}/about): 简介、在线简历 (PDF) 与联系方式`,
      `- [Blog](${SITE_URL}/blog/): 全部文章（知乎首发内容的完整归档）`,
      `- [Tags](${SITE_URL}/tags/): 按标签浏览`,
      `- [RSS](${SITE_URL}/index.xml)`,
      "",
      "## Social",
      "",
      "- [GitHub](https://github.com/YoungY620)",
      "- [X (Twitter)](https://x.com/PakYoungE)",
      "- [知乎](https://www.zhihu.com/people/bob-71-97)",
      "- [Substack](https://youngpatrick.substack.com/)",
      "- [LinkedIn](https://www.linkedin.com/in/yi-yang-377bb7266)",
      "",
      "## Blog posts",
      "",
    ]

    const full: string[] = [
      "# 杨翌 (Yi Yang) — full content",
      "",
      "> All blog posts in full. Source of truth: https://youngy620.github.io/",
      "",
    ]

    for (const f of posts) {
      const fm = f.data.frontmatter ?? {}
      const title = (fm.title as string) ?? f.data.slug
      const url = `${SITE_URL}/${f.data.slug}`
      const desc = firstParagraph(f.data.text ?? "")
      lines.push(`- [${title}](${url})${desc ? `: ${desc}` : ""}`)
      full.push(`## ${title}`, "", `URL: ${url}`, "", f.data.text ?? "", "", "---", "")
    }

    lines.push("", "## Optional", "", `- [Resume (PDF)](${SITE_URL}/assets/resume2026-cn.pdf): 在线简历`, "")

    yield write({
      ctx,
      content: lines.join("\n"),
      slug: "llms.txt" as never,
      ext: "",
    })
    yield write({
      ctx,
      content: full.join("\n"),
      slug: "llms-full.txt" as never,
      ext: "",
    })
  },
  async *partialEmit(ctx, content, resources) {
    yield* this.emit(ctx, content, resources)
  },
})
