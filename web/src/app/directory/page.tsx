import type { Metadata } from "next";
import { DirectoryView, load, metadataFor, type Search } from "./shared";

type Props = { searchParams: Promise<Search> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return metadataFor(await searchParams);
}

export default async function DirectoryPage({ searchParams }: Props) {
  return <DirectoryView loaded={await load(await searchParams)} />;
}
