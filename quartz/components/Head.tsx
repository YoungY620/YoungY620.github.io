import { i18n } from "../i18n"
import { FullSlug, getFileExtension, joinSegments, pathToRoot } from "../util/path"
import { CSSResourceToStyleElement, JSResourceToScriptElement } from "../util/resources"
import { googleFontHref, googleFontSubsetHref } from "../util/theme"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { unescapeHTML } from "../util/escape"
import { SAME_AS } from "../util/identity"
import { readFileSync } from "fs"

function mdToPlain(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\(([^)]*)\)/g, "$1 ($2)")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

// 从 about.md 的「## 常见问题」段落派生 FAQPage 结构化数据，
// 保证可见文案是唯一事实源，编辑后 JSON-LD 自动同步
function parseFaq(text: string): object[] {
  const m = text.match(/##\s*常见问题[\s\S]*$/)
  if (!m) return []
  const blocks = m[0]
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)
  const out: object[] = []
  for (const block of blocks) {
    // 每段格式：「**问题**」后跟答案（可在同段换行）
    const q = block.match(/^\*\*(.+?)\*\*\s*\n?([\s\S]*)$/)
    if (q && q[2].trim()) {
      out.push({
        "@type": "Question",
        name: mdToPlain(q[1]),
        acceptedAnswer: { "@type": "Answer", text: mdToPlain(q[2]) },
      })
    }
  }
  return out
}
export default (() => {
  const Head: QuartzComponent = ({
    cfg,
    fileData,
    externalResources,
    ctx,
  }: QuartzComponentProps) => {
    const titleSuffix = cfg.pageTitleSuffix ?? ""
    const title =
      (fileData.frontmatter?.title ?? i18n(cfg.locale).propertyDefaults.title) + titleSuffix
    const description =
      fileData.frontmatter?.socialDescription ??
      fileData.frontmatter?.description ??
      unescapeHTML(fileData.description?.trim() ?? i18n(cfg.locale).propertyDefaults.description)

    const { css, js, additionalHead } = externalResources

    const url = new URL(`https://${cfg.baseUrl ?? "example.com"}`)
    const path = url.pathname as FullSlug
    const baseDir = fileData.slug === "404" ? path : pathToRoot(fileData.slug!)
    const iconPath = joinSegments(baseDir, "static/icon.png")

    // Url of current page
    const socialUrl =
      fileData.slug === "404" ? url.toString() : joinSegments(url.toString(), fileData.slug!)

    const ogImageDefaultPath = `https://${cfg.baseUrl}/static/og-image.png`
    // 文章有封面图时，直接用封面作为分享卡片；否则用默认品牌卡片
    const coverFm = fileData.frontmatter?.cover as string | undefined
    let ogImagePath = ogImageDefaultPath
    if (coverFm) {
      const clean = coverFm.replace(/^(\.\.\/|\.\/)/, "")
      ogImagePath = clean.startsWith("http") ? clean : `https://${cfg.baseUrl}/${clean}`
    }

    const siteUrl = `https://${cfg.baseUrl}`
    const canonicalUrl =
      fileData.slug === "index" ? `${siteUrl}/` : `${siteUrl}/${fileData.slug}`
    const person = {
      "@type": "Person",
      "@id": `${siteUrl}/#person`,
      name: "杨翌",
      alternateName: "Yi Yang",
      jobTitle: "Engineer",
      email: "mailto:youngyee620@gmail.com",
      url: siteUrl,
      image: `${siteUrl}/static/icon.png`,
      sameAs: SAME_AS,
      alumniOf: [
        { "@type": "CollegeOrUniversity", name: "Northeastern University (China)" },
        { "@type": "CollegeOrUniversity", name: "Tsinghua University" },
      ],
      worksFor: { "@type": "Organization", name: "Moonshot AI" },
    }
    const graph: Record<string, unknown>[] = [
      {
        "@type": "WebSite",
        "@id": `${siteUrl}/#website`,
        url: siteUrl,
        name: cfg.pageTitle,
        inLanguage: ["zh-CN", "en"],
        publisher: { "@id": `${siteUrl}/#person` },
      },
      person,
      {
        "@type": "WebPage",
        "@id": canonicalUrl,
        url: canonicalUrl,
        name: title,
        inLanguage: ["zh-CN", "en"],
        isPartOf: { "@id": `${siteUrl}/#website` },
        about: { "@id": `${siteUrl}/#person` },
      },
    ]
    if (fileData.slug?.startsWith("blog/") && fileData.slug !== "blog/index") {
      const post: Record<string, unknown> = {
        "@type": "BlogPosting",
        "@id": `${canonicalUrl}#post`,
        headline: title,
        url: canonicalUrl,
        inLanguage: "zh-CN",
        isPartOf: { "@id": `${siteUrl}/#website` },
        author: { "@id": `${siteUrl}/#person` },
        mainEntityOfPage: canonicalUrl,
      }
      const date = fileData.frontmatter?.date ?? fileData.frontmatter?.created
      if (date) post.datePublished = new Date(date as string).toISOString()
      const tags = fileData.frontmatter?.tags as string[] | undefined
      if (tags?.length) post.keywords = tags.join(", ")
      const cover = fileData.frontmatter?.cover as string | undefined
      if (cover) {
        const clean = cover.replace(/^\.\.\//, "/").replace(/^\.\//, "/")
        post.image = `${siteUrl}${clean.startsWith("/") ? clean : `/${clean}`}`
      }
      graph.push(post)
    }
    if (fileData.slug === "about" && fileData.filePath) {
      try {
        const src = readFileSync(fileData.filePath, "utf-8")
        const faq = parseFaq(src)
        if (faq.length > 0) {
          graph.push({ "@type": "FAQPage", mainEntity: faq })
        }
      } catch {
        // 源文件不可读时跳过 FAQ 结构化数据，不影响构建
      }
    }
    const jsonLd = JSON.stringify({ "@context": "https://schema.org", "@graph": graph })

    return (
      <head>
        <title>{title}</title>
        <meta charSet="utf-8" />
        <link rel="canonical" href={canonicalUrl} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
        {cfg.theme.cdnCaching && cfg.theme.fontOrigin === "googleFonts" && (
          <>
            <link rel="preconnect" href="https://fonts.googleapis.com" />
            <link rel="preconnect" href="https://fonts.gstatic.com" />
            <link rel="stylesheet" href={googleFontHref(cfg.theme)} />
            {cfg.theme.typography.title && (
              <link rel="stylesheet" href={googleFontSubsetHref(cfg.theme, cfg.pageTitle)} />
            )}
          </>
        )}
        <link rel="preconnect" href="https://cdnjs.cloudflare.com" crossOrigin="anonymous" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />

        <meta name="og:site_name" content={cfg.pageTitle}></meta>
        <meta property="og:title" content={title} />
        <meta property="og:type" content="website" />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={title} />
        <meta name="twitter:description" content={description} />
        <meta property="og:description" content={description} />
        <meta property="og:image:alt" content={description} />

        <meta property="og:image" content={ogImagePath} />
        <meta property="og:image:url" content={ogImagePath} />
        <meta name="twitter:image" content={ogImagePath} />
        <meta
          property="og:image:type"
          content={`image/${getFileExtension(ogImagePath) ?? "png"}`}
        />

        {cfg.baseUrl && (
          <>
            <meta property="twitter:domain" content={cfg.baseUrl}></meta>
            <meta property="og:url" content={socialUrl}></meta>
            <meta property="twitter:url" content={socialUrl}></meta>
          </>
        )}

        <link rel="icon" href={iconPath} />
        <meta name="description" content={description} />
        <meta name="generator" content="Quartz" />

        {css.map((resource) => CSSResourceToStyleElement(resource, true))}
        {js
          .filter((resource) => resource.loadTime === "beforeDOMReady")
          .map((res) => JSResourceToScriptElement(res, true))}
        {additionalHead.map((resource) => {
          if (typeof resource === "function") {
            return resource(fileData)
          } else {
            return resource
          }
        })}
      </head>
    )
  }

  return Head
}) satisfies QuartzComponentConstructor
