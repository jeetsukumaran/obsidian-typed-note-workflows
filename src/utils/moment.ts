import { moment as obsidianMoment } from "obsidian";

// Obsidian exports the callable Moment function, but declares a namespace import.
// Use Moment's callable type with either esModuleInterop setting. This type query
// adds no runtime import: the installed plugin still uses Obsidian's date library.
const bundledMoment: unknown = obsidianMoment;
export const moment = bundledMoment as typeof import("moment");
