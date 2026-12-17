import { dirname } from "path";
import { fileURLToPath } from "url";
import { readFileSync } from "fs";
import { FlatCompat } from "@eslint/eslintrc";
import i18next from "eslint-plugin-i18next";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

// Files not yet moved to t() (shrink-only; see scripts/check-i18n.mjs).
// Route-group folders like "(super-admin)" and "[id]" are glob syntax, so they are escaped to match literally.
const legacy = JSON.parse(readFileSync(new URL("./scripts/i18n-legacy-allowlist.json", import.meta.url), "utf8")).files
  .map((f) => f.replace(/[()[\]{}!*?+@]/g, "\\$&"));

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  // No literal user-facing text in JSX: text children, string literals inside JSX expressions, and the
  // attributes people read or hear (labels, titles, aria-*). Everything else (href, name, variant…) is code.
  {
    files: ["src/**/*.tsx"],
    plugins: { i18next },
    rules: {
      "i18next/no-literal-string": ["error", {
        mode: "jsx-only",
        "jsx-attributes": { include: ["label", "title", "sub", "hint", "description", "placeholder", "alt", "aria-label", "aria-description", "submitLabel", "confirmLabel", "cancelLabel", "triggerLabel", "header", "message"] },
        words: { exclude: ["[0-9!-/:-@[-`{-~ ·—…×•৳→←↑↓]+", "[A-Z_-]+", "Kosh", "CSV", "Excel", "বাংলা"] },
        // next-intl translators: t, tc, tNav… (strings passed to them are keys, not text)
        callees: { exclude: ["t", "t[a-z]{1,2}", "t[A-Z]\\w*", "require", "includes", "startsWith", "endsWith", "has", "get", "set", "searchParams\\.\\w+"] },
        message: "User-facing text must come from t() (src/i18n/messages/*.json).",
      }],
    },
  },
  { files: [...legacy, "src/app/dev/**", "**/*.dev.tsx"], rules: { "i18next/no-literal-string": "off" } },
  // Media (photos, logos, avatars): plain <img> on purpose. The files are already small, pre-sized WebP made in the
  // browser (96 px thumb / 512 px photo), served by short-lived signed Storage URLs that change every 15 minutes, so
  // next/image would only re-fetch and re-encode them on the server (extra cost, no cache hits). width/height are set.
  { files: ["src/components/media/**", "src/components/ui/feedback.tsx", "src/components/students/student-profile-view.tsx",
    "src/components/shell/app-shell.tsx"],
    rules: { "@next/next/no-img-element": "off" } },
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
