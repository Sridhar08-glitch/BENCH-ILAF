import type { Metadata } from "next";
import { MarketView, load, metadataFor, type Search } from "./shared";

type Props = { searchParams: Promise<Search> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return metadataFor(await searchParams);
}

export default async function MarketplacePage({ searchParams }: Props) {
  return <MarketView loaded={await load(await searchParams)} />;
}
