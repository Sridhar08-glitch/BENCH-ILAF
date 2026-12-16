import { StateScreen } from "./StateScreen";

// A card link that does not open: unpublished, removed or never existed. The page says so in plain words and offers a way
// forward; the status stays 404 so search engines do not index it. The card's owner sees a different page (OwnerNotice).
export default function NotFound() {
  return <StateScreen kind="missing" />;
}
