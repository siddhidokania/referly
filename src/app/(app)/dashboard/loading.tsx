import { Card, Spinner } from "@/components/ui";

export default function Loading() {
  return (
    <Card className="flex flex-col items-center px-6 py-20 text-center">
      <Spinner />
      <p className="mt-4 text-sm font-medium text-zinc-900">Loading your jobs…</p>
    </Card>
  );
}
