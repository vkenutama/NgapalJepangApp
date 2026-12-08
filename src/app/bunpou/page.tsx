import { redirect } from "next/navigation";

export default function BunpouRedirectPage() {
  redirect("/browse?kind=bunpou");
}
