import { system } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";
import { getGuideCategories } from "./registry.js";
import "./categories/index.js";

const tr = translate => ({ translate });

export async function showGuide(player, firstJoin = false, retries = 10) {
    try {
        let category;
        let page;
        while (player.isValid) {
            const categories = getGuideCategories();
            const form = new ActionFormData();
            if (page) {
                form.title(tr(page.title)).body({ rawtext: page.lines.flatMap((key, i) => [
                    ...(i ? [{ text: "\n\n" }] : []), tr(key)
                ]) }).button(tr("rsp.guide.back"));
            } else if (category) {
                form.title(tr(category.title)).body(tr(category.description));
                for (const entry of category.pages) form.button(tr(entry.title));
                form.button(tr("rsp.guide.back"));
            } else {
                form.title(tr(firstJoin ? "rsp.guide.welcome.title" : "rsp.guide.title"))
                    .body(tr(firstJoin ? "rsp.guide.welcome.description" : "rsp.guide.description"));
                for (const entry of categories) form.button(tr(entry.title));
                form.button(tr("rsp.guide.close"));
            }
            const response = await form.show(player);
            if (response.canceled) {
                if (firstJoin && !category && response.cancelationReason === "UserBusy" && retries > 0) {
                    system.runTimeout(() => showGuide(player, true, retries - 1), 20);
                }
                return;
            }
            if (page) page = undefined;
            else if (category) {
                page = category.pages[response.selection];
                if (!page) category = undefined;
            } else {
                category = categories[response.selection];
                if (!category) return;
                firstJoin = false;
            }
        }
    } catch (error) {
        console.warn(`[RSP Guide] ${error}`);
    }
}
