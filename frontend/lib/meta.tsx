import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "StayWise — Explainable Customer Churn Analytics",
  description:
    "Understand which customers are at risk of leaving, why, and what retention ideas to test next. Powered by Logistic Regression, SHAP, FastAPI, and Next.js.",
};

const themeInitScript = `
(function() {
  try {
    var stored = localStorage.getItem("staywise-color-scheme");
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta && (stored === "light" || stored === "dark")) {
      meta.setAttribute("content", stored);
    }
  } catch (e) {}
})();
`;

export function ThemeHeadScript() {
  return (
    <>
      <meta name="color-scheme" content="light dark" />
      <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
    </>
  );
}
