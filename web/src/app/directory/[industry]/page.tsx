import type { Metadata } from "next";
import { DirectoryView, load, metadataFor, type Search } from "../shared";

type Props = { params: Promise<{ industry: string }>; searchParams: Promise<Search> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { industry } = await params;
  return metadataFor(await searchParams, industry);
}

export default async function IndustryPage({ params, searchParams }: Props) {
  const { industry } = await params;
  return <DirectoryView loaded={await load(await searchParams, industry)} industrySlug={industry} />;
}
