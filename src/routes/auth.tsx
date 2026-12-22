import { createFileRoute } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { SignInCard } from "@/components/quiz/SignInCard";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Login — Quiz-WCIS" },
      { name: "description", content: "Sign in with Google to start your quiz." },
      { property: "og:title", content: "Login — Quiz-WCIS" },
      { property: "og:description", content: "Sign in with Google to start your quiz." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

function AuthPage(): ReactElement {
  return <SignInCard />;
}
