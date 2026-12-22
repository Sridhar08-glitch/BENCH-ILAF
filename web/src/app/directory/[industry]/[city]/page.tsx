import type { Metadata } from "next";
import { DirectoryView, load, metadataFor, type Search } from "../../shared";

type Props = { params: Promise<{ industry: string; city: string }>; searchParams: Promise<Search> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { industry, city } = await params;
  return metadataFor(await searchParams, industry, city);
}

export default async function CityPage({ params, searchParams }: Props) {
  const { industry, city } = await params;
  return <DirectoryView loaded={await load(await searchParams, industry, city)} industrySlug={industry} citySlug={city} />;
}
