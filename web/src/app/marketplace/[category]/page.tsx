import type { Metadata } from "next";
import { MarketView, load, metadataFor, type Search } from "../shared";

type Props = { params: Promise<{ category: string }>; searchParams: Promise<Search> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { category } = await params;
  return metadataFor(await searchParams, category);
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { category } = await params;
  return <MarketView loaded={await load(await searchParams, category)} categorySlug={category} />;
}
