import obsidianmd from "eslint-plugin-obsidianmd";

export default [
    { ignores: ["node_modules/**", "main.js", "tests/**", "scripts/**"] },
    ...obsidianmd.configs.recommended,
    {
        files: ["package.json"],
        rules: {
            // Tests supply the date library that the plugin imports from Obsidian.
            "depend/ban-dependencies": ["error", { allowed: ["moment"] }],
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
            "@typescript-eslint/no-unsafe-assignment": "error",
            "@typescript-eslint/no-unsafe-member-access": "error",
            "@typescript-eslint/no-unsafe-argument": "error",
            "@typescript-eslint/no-unsafe-call": "error",
            "@typescript-eslint/no-unsafe-return": "error",
        },
    },
];
