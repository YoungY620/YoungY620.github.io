import { PageLayout, SharedLayout } from "./quartz/cfg"
import * as Component from "./quartz/components"
import { SimpleSlug } from "./quartz/util/path"

const headerRow = Component.Flex({
  components: [
    { Component: Component.PageTitle(), grow: true },
    { Component: Component.Search() },
    { Component: Component.Darkmode() },
  ],
})

const notOnIndex = (page: { fileData: { slug?: string } }) => page.fileData.slug !== "index"
const onlyOnIndex = (page: { fileData: { slug?: string } }) => page.fileData.slug === "index"

const selectedNotes = Component.RecentNotes({
  title: "Selected Writing",
  limit: 3,
  linkToMore: false,
  showTags: false,
  filter: (f) =>
    [
      "blog/thss-914-exam-prep",
      "blog/join-kimi",
      "blog/glean-11-06-inaugural",
    ].includes(f.slug ?? ""),
  sort: () => 0,
})

const recentNotes = Component.RecentNotes({
  title: "Recent Notes",
  limit: 3,
  linkToMore: "blog" as SimpleSlug,
  showTags: false,
  filter: (f) => (f.slug?.startsWith("blog/") && f.slug !== "blog/index") ?? false,
})

// components shared across all pages
export const sharedPageComponents: SharedLayout = {
  head: Component.Head(),
  header: [],
  afterBody: [Component.MobileOnly(selectedNotes), Component.MobileOnly(recentNotes)],
  footer: Component.Footer({
    links: {
      GitHub: "https://github.com/YoungY620",
      "X / Twitter": "https://x.com/PakYoungE",
      LinkedIn: "https://www.linkedin.com/in/yi-yang-377bb7266",
      知乎: "https://www.zhihu.com/people/bob-71-97",
      Substack: "https://youngpatrick.substack.com/",
    },
  }),
}

// components for pages that display a single page (e.g. a single note)
export const defaultContentPageLayout: PageLayout = {
  beforeBody: [
    Component.ConditionalRender({
      component: Component.Dappled(),
      condition: onlyOnIndex,
    }),
    Component.ConditionalRender({
      component: Component.Breadcrumbs(),
      condition: notOnIndex,
    }),
    Component.ConditionalRender({
      component: Component.ArticleTitle(),
      condition: notOnIndex,
    }),
    Component.ConditionalRender({
      component: Component.ContentMeta(),
      condition: notOnIndex,
    }),
    Component.ConditionalRender({
      component: Component.TagList(),
      condition: notOnIndex,
    }),
  ],
  left: [
    headerRow,
    Component.MobileOnly(Component.Spacer()),
    Component.DesktopOnly(selectedNotes),
    Component.DesktopOnly(recentNotes),
  ],
  right: [
    Component.DepartureBoard(),
    Component.DesktopOnly(Component.TableOfContents()),
    Component.Backlinks(),
  ],
}

// components for pages that display lists of pages (e.g. tags or folders)
export const defaultListPageLayout: PageLayout = {
  beforeBody: [
    Component.Breadcrumbs(),
    Component.ArticleTitle(),
    Component.ContentMeta(),
    Component.ConditionalRender({
      component: Component.AllTags(),
      condition: (page) => page.fileData.slug === "blog/index",
    }),
  ],
  left: [headerRow, Component.MobileOnly(Component.Spacer())],
  right: [Component.DepartureBoard()],
}
