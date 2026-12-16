import { RedirectTo } from "@/components/people/RedirectTo";

// The team moved into People (/app/people). Old links, bookmarks and guides land there.
export default function TeamRedirect() {
  return <RedirectTo href="/app/people" />;
}
