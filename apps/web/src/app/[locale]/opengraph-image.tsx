import { ImageResponse } from "next/og";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "Taskora";

const TEXT = {
  fr: { title: "Des missions rémunérées, payées en dollars.", line: "Sondages, applications, micro-tâches. Inscription gratuite." },
  en: { title: "Paid missions, paid out in US dollars.", line: "Surveys, apps, micro-tasks. Free sign-up." },
};

/** Image de partage (CDC 3, Open Graph) : bandeau bleu nuit, marque et promesse, sans décor. */
export default async function OpenGraphImage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const text = TEXT[locale === "en" ? "en" : "fr"];
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#0b1533", color: "#e8ecf7", padding: "72px 80px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
            <div style={{ width: 52, height: 10, borderRadius: 5, background: "#5c84ff" }} />
            <div style={{ width: 32, height: 10, borderRadius: 5, background: "#e8ecf7" }} />
            <div style={{ width: 20, height: 10, borderRadius: 5, background: "#a093ff" }} />
          </div>
          <div style={{ fontSize: 44, fontWeight: 700, letterSpacing: -1.5 }}>taskora</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.05, letterSpacing: -2, maxWidth: 960 }}>{text.title}</div>
          <div style={{ fontSize: 30, color: "#a3acc4" }}>{text.line}</div>
        </div>
      </div>
    ),
    size,
  );
}
