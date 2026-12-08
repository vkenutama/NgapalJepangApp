import { NextRequest, NextResponse } from "next/server";
import {
  isAuthEnabled,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const enabled = isAuthEnabled();
  if (!enabled) {
    return NextResponse.json({ enabled: false, authenticated: true });
  }
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const authenticated = await verifySessionToken(token);
  return NextResponse.json({ enabled: true, authenticated });
}
