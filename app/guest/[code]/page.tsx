import { RoomView } from "@/components/RoomView";
export default async function Guest({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return <RoomView guest code={(await params).code.toUpperCase()} />;
}
