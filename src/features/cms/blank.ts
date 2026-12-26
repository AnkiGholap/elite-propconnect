import type { CmsKind, LocalityContent, PageContent, PostContent } from "./schema";

type Content = PostContent | PageContent | LocalityContent;

export const blankContent = (kind: CmsKind): Content =>
  kind === "post"
    ? { title: "", slug: "", excerpt: "", body: "" }
    : kind === "page"
      ? { title: "", slug: "", sections: [] }
      : { city: "", name: "", slug: "", summary: "", gettingAround: "", livingHere: "", amenitiesAndSchools: "", investmentNotes: "", bestFor: [], sourcesNote: "", heroImageKey: null, heroAlt: "", latitude: null, longitude: null };
