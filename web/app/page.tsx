import { Dashboard } from "@/components/Dashboard";

// The backend's Whoop OAuth callback redirects here with ?whoop=connected or ?whoop_error=…
export default async function Home({ searchParams }: PageProps<"/">) {
  const { whoop, whoop_error } = await searchParams;
  const whoopError = typeof whoop_error === "string" ? whoop_error : undefined;

  return (
    <Dashboard
      initialNotice={whoop === "connected" ? "Whoop connected. Press “Sync Whoop” to pull your latest data." : undefined}
      initialError={whoopError ? `Whoop sign-in failed: ${whoopError}` : undefined}
    />
  );
}
