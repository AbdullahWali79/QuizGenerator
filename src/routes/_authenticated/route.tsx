import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getNeon } from "@/integrations/neon/client";
import { RETURN_KEY } from "@/lib/session";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await getNeon().auth.getUser();
    if (data.user === null) {
      if (location.pathname.startsWith("/quiz/")) {
        sessionStorage.setItem(RETURN_KEY, location.pathname);
      }
      throw redirect({ to: "/auth" });
    }
  },
  component: Outlet,
});
