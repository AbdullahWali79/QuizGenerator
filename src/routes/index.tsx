import { createFileRoute } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { SignInCard } from "@/components/quiz/SignInCard";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Quiz-WCIS — Online Quiz" },
      { name: "description", content: "Create quizzes from Excel and let students sign in with Google to take them." },
      { property: "og:title", content: "Quiz-WCIS — Online Quiz" },
      { property: "og:description", content: "Create quizzes from Excel and let students sign in with Google to take them." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index(): ReactElement {
  return <SignInCard />;
}
