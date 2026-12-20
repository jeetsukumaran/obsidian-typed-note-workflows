import obsidianmd from "eslint-plugin-obsidianmd";

export default [
    { ignores: ["node_modules/**", "main.js", "tests/**", "scripts/**"] },
    ...obsidianmd.configs.recommended,
    {
        files: ["package.json"],
        rules: {
            // Test doubles use Obsidian's YAML and date-library semantics.
            // These development dependencies are excluded from the plugin bundle.
            "depend/ban-dependencies": ["error", { allowed: ["js-yaml", "moment"] }],
        },
    },
    {
        files: ["src/**/*.ts"],
        languageOptions: {
            parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
        },
        rules: {
            "@typescript-eslint/restrict-template-expressions": "error",
            "@typescript-eslint/no-base-to-string": "error",
            "no-undef": "off",
            "@typescript-eslint/no-unsafe-assignment": "off",
            "@typescript-eslint/no-unsafe-member-access": "off",
            "@typescript-eslint/no-unsafe-argument": "off",
        },
    },
];
