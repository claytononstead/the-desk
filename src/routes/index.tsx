import { createFileRoute } from "@tanstack/react-router";
import { BettingDesk } from "@/components/betting-desk";

export const Route = createFileRoute("/")({ component: BettingDesk });
