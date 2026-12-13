import { Join } from "@/components/Join";
export default async function JoinPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return <Join code={(await params).code.toUpperCase()} />;
}
