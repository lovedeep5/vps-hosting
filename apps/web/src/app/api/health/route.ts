// Liveness check for Dokploy and uptime monitors.
export function GET() {
  return Response.json({ status: "ok" });
}
