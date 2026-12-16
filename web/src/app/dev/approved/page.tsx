import { notFound } from "next/navigation";
import { Fixture } from "./Fixture";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ list?: string; stale?: string }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  return <Fixture list={params.list === "1"} stale={params.stale === "1"} />;
}
