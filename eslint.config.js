import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

// Pictogrammes Unicode : l'interface s'en passe, les icônes viennent de lucide-react.
const EMOJI = "/[\\u{1F000}-\\u{1FAFF}\\u{2600}-\\u{27BF}\\u{FE0F}]/u";

export default tseslint.config(
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/.next/**", "**/generated/**", "**/coverage/**", ".local/**", "backups/**", "docs/api/**", "**/next-env.d.ts", "apps/web/public/sw.js"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{js,mjs,cjs}"],
    languageOptions: { globals: { ...globals.node } },
  },
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // Une promesse oubliée, c'est un paiement dont on ignore l'issue : interdit.
      // test() de node:test enregistre le test et renvoie une promesse qu'il ne faut pas attendre.
      "@typescript-eslint/no-floating-promises": ["error", { allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] }] }],
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true, allowBoolean: true, allowNullish: true }],
      // Les contrôleurs NestJS déclarent des méthodes async qui délèguent sans attendre.
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      eqeqeq: ["error", "always", { null: "ignore" }],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/ui/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    languageOptions: { globals: { ...globals.browser } },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    // prisma.config.ts est lu par la CLI Prisma et n'appartient à aucun tsconfig :
    // sans projet TypeScript, les règles fondées sur les types ne peuvent pas l'analyser.
    files: ["packages/database/prisma.config.ts"],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Les décorateurs de NestJS ont besoin des classes importées à l'exécution
    // (métadonnées de types) : les y transformer en « import type » casserait l'injection.
    files: ["apps/api/**/*.ts"],
    rules: { "@typescript-eslint/consistent-type-imports": "off" },
  },
  {
    files: ["**/*.{ts,tsx,js,mjs}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: `Literal[value=${EMOJI}]`, message: "Pas d'emoji : utiliser une icône lucide-react." },
        { selector: `TemplateElement[value.raw=${EMOJI}]`, message: "Pas d'emoji : utiliser une icône lucide-react." },
        { selector: `JSXText[value=${EMOJI}]`, message: "Pas d'emoji : utiliser une icône lucide-react." },
      ],
    },
  },
);
