import { RedirectTo } from "@/components/people/RedirectTo";

// Departments moved into People (/app/people, Departments view). Old links, bookmarks and guides land there.
export default function DepartmentsRedirect() {
  return <RedirectTo href="/app/people?view=departments" />;
}
