import esbuild from "esbuild";
import process from "node:process";
import { builtinModules } from "node:module";
import { readFile } from "node:fs/promises";

// Preserve the license of every library included in the distributable bundle.
const notices = await Promise.all([
    ["Typed Note Workflows", "LICENSE"],
    ["LiquidJS", "node_modules/liquidjs/LICENSE"],
    ["obsidian-bases-adapter", "node_modules/obsidian-bases-adapter/LICENSE"],
].map(async ([name, path]) => `${name}\n${await readFile(path, "utf8")}`));
const banner = `/*!\n${notices.join("\n\n")}\n*/`;

const prod = process.argv[2] === "production";

const context = await esbuild.context({
    entryPoints: ["src/main.ts"],
    bundle: true,
    external: [
        "obsidian",
        "electron",
        "@codemirror/autocomplete",
        "@codemirror/collab",
        "@codemirror/commands",
        "@codemirror/language",
        "@codemirror/lint",
        "@codemirror/search",
        "@codemirror/state",
        "@codemirror/view",
        "@lezer/common",
        "@lezer/highlight",
        "@lezer/lr",
        ...builtinModules,
        ...builtinModules.map(name => `node:${name}`),
    ],
    format: "cjs",
    platform: "browser",
    banner: { js: banner },
    target: "es2020",
    logLevel: "info",
    sourcemap: prod ? false : "inline",
    treeShaking: true,
    outfile: "main.js",
    minify: prod,
});

if (prod) {
    await context.rebuild();
    await context.dispose();
} else {
    await context.watch();
}
