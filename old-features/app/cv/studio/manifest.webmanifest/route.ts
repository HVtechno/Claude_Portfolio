// /cv/studio/manifest.webmanifest: makes the home-screen CV Studio a proper web app (needed for notifications on iPhone).
export const dynamic = "force-static";
export function GET() {
  const m = {
    name: "CV Studio", short_name: "CV Studio", id: "/cv/studio", start_url: "/cv/studio", scope: "/cv/studio",
    display: "standalone", background_color: "#070a14", theme_color: "#070a14",
    icons: [{ src: "/cv/studio/apple-icon.png", sizes: "180x180", type: "image/png" }, { src: "/cv/studio/icon.png", sizes: "512x512", type: "image/png", purpose: "any" }],
  };
  return new Response(JSON.stringify(m), { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "public, max-age=3600" } });
}
