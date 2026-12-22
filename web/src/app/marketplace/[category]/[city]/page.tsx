import type { Metadata } from "next";
import { MarketView, load, metadataFor, type Search } from "../../shared";

type Props = { params: Promise<{ category: string; city: string }>; searchParams: Promise<Search> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { category, city } = await params;
  return metadataFor(await searchParams, category, city);
}

export default async function CityPage({ params, searchParams }: Props) {
  const { category, city } = await params;
  return <MarketView loaded={await load(await searchParams, category, city)} categorySlug={category} citySlug={city} />;
}
