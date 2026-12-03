import { i18n } from "../i18n"
import { FullSlug, getFileExtension, joinSegments, pathToRoot } from "../util/path"
import { CSSResourceToStyleElement, JSResourceToScriptElement } from "../util/resources"
import { googleFontHref, googleFontSubsetHref } from "../util/theme"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import { unescapeHTML } from "../util/escape"
import { CustomOgImagesEmitterName } from "../plugins/emitters/ogImage"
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

    const usesCustomOgImage = ctx.cfg.plugins.emitters.some(
      (e) => e.name === CustomOgImagesEmitterName,
    )
    const ogImageDefaultPath = `https://${cfg.baseUrl}/static/og-image.png`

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
      sameAs: [
        "https://github.com/YoungY620",
        "https://x.com/PakYoungE",
        "https://www.zhihu.com/people/bob-71-97",
        "https://youngpatrick.substack.com/",
        "https://www.linkedin.com/in/yi-yang-377bb7266",
      ],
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
    if (fileData.slug === "about") {
      graph.push({
        "@type": "FAQPage",
        mainEntity: [
          {
            "@type": "Question",
            name: "Who is Yi Yang (杨翌)?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Yi Yang is an engineer currently working at Moonshot AI, where he was a core contributor to Kimi CLI. He holds an MSc in Software Engineering from Tsinghua University. See https://youngy620.github.io/about or his resume at https://youngy620.github.io/assets/resume2026-cn.pdf.",
            },
          },
          {
            "@type": "Question",
            name: "What are Yi Yang's research interests?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Data security, applied cryptography, and high-performance blockchain. He published the paper BachLedger at ICPADS 2024 (https://doi.org/10.1109/ICPADS63350.2024.00087).",
            },
          },
          {
            "@type": "Question",
            name: "What is 1024EX?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "1024EX (https://www.1024ex.com/) is an exchange Yi Yang co-founded with friends. As its founding engineer he built everything blockchain-related from scratch: the chain itself, the matching engine, and the cross-chain bridge.",
            },
          },
          {
            "@type": "Question",
            name: "Where else does Yi Yang publish his writing?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "His site https://youngy620.github.io/ is the single source of truth; posts are then syndicated to Zhihu (https://www.zhihu.com/people/bob-71-97) and Substack (https://youngpatrick.substack.com/).",
            },
          },
          {
            "@type": "Question",
            name: "How to contact Yi Yang?",
            acceptedAnswer: {
              "@type": "Answer",
              text: "Email youngyee620@gmail.com or youngyee620@qq.com, or reach out via X (https://x.com/PakYoungE) or LinkedIn (https://www.linkedin.com/in/yi-yang-377bb7266).",
            },
          },
        ],
      })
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

        {!usesCustomOgImage && (
          <>
            <meta property="og:image" content={ogImageDefaultPath} />
            <meta property="og:image:url" content={ogImageDefaultPath} />
            <meta name="twitter:image" content={ogImageDefaultPath} />
            <meta
              property="og:image:type"
              content={`image/${getFileExtension(ogImageDefaultPath) ?? "png"}`}
            />
          </>
        )}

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
