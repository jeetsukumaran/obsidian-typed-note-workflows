import { App, Modal, Setting } from "obsidian";

/** Choose whether reshelving also applies the current filename rules. */
export class ReshelveModal extends Modal {
    private autoRename = true;
    private submitted = false;
    private resolve: ((autoRename: boolean | null) => void) | null = null;

    constructor(app: App) { super(app); }

    onOpen(): void {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.createEl("h2", { text: "Reshelve typed note" });
        new Setting(contentEl)
            .setName("Rename file")
            .setDesc("Apply current filename rules. Turn off to preserve the current filename.")
            .addToggle(toggle => toggle.setValue(this.autoRename).onChange(value => { this.autoRename = value; }));
        new Setting(contentEl)
            .addButton(button => button.setButtonText("Reshelve").setCta().onClick(() => {
                this.submitted = true;
                this.close();
            }))
            .addButton(button => button.setButtonText("Cancel").onClick(() => this.close()));
    }

    onClose(): void {
        this.contentEl.empty();
        this.resolve?.(this.submitted ? this.autoRename : null);
        this.resolve = null;
    }

    openAndGetValue(): Promise<boolean | null> {
        return new Promise(resolve => { this.resolve = resolve; this.open(); });
    }
}
