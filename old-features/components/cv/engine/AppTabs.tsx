"use client";
// Tabs on the recruiter page: CV | Cover letter | Motivation letter (+ PDF per tab).
import { useState, type ReactNode } from "react";

export default function AppTabs({ slug, tabs }: { slug: string; tabs: { key: string; label: string; node: ReactNode }[] }) {
  const [tab, setTab] = useState(tabs[0]?.key || "cv");
  return (
    <>
      <div className="cva-bar">
        {tabs.length > 1 && (
          <div className="cva-tabs">
            {tabs.map((t) => (
              <button key={t.key} className={t.key === tab ? "on" : ""} onClick={() => setTab(t.key)}>
                {t.label}
              </button>
            ))}
          </div>
        )}
        <div className="cva-actions">
          <a className="cvp-btn primary" href={`/api/cv/a/${slug}/pdf?doc=${tab}`}>⬇ PDF</a>
          <a className="cvp-btn ghost" href={`/?for=${slug}`}>Portfolio ↗</a>
        </div>
      </div>
      {tabs.map((t) => (
        <div key={t.key} hidden={t.key !== tab}>{t.node}</div>
      ))}
    </>
  );
}
