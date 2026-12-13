import { RoomView } from "@/components/RoomView";
export default async function Host({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return <RoomView code={(await params).code.toUpperCase()} />;
}
