import { notFound } from "next/navigation";
import { SemanticTuningClient } from "./SemanticTuningClient";

export const dynamic = "force-dynamic";

export default function DevSemanticTuningPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <SemanticTuningClient />;
}
