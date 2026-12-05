import { ActionFormData } from "@minecraft/server-ui";
import { tr } from "../registry.js";
import { reopen, reportError } from "../renderer.js";
import { getTranslationPreferences } from "../../features/chat/translation.js";
const P = "rsp:translation_";
const K = "rsp.settings.translation.";
const languages = [["af", "Afrikaans"], ["az", "azərbaycan"], ["su", "Basa Sunda"], ["bs", "bosanski"], ["ca", "català"], ["ceb", "Cebuano"], ["sn", "chiShona"], ["co", "corsu"], ["cy", "Cymraeg"], ["da", "dansk"], ["de", "Deutsch"], ["et", "eesti"], ["en", "English"], ["es", "español"], ["eo", "Esperanto"], ["eu", "euskara"], ["tl", "Filipino (Pilipinas)"], ["fr", "français"], ["fy", "Frysk"], ["ga", "Gaeilge"], ["gl", "galego"], ["gd", "Gàidhlig"], ["ha", "Hausa"], ["hmn", "Hmoob"], ["hr", "hrvatski"], ["ig", "Igbo"], ["rw", "Ikinyarwanda"], ["id", "Indonesia"], ["xh", "IsiXhosa"], ["zu", "isiZulu"], ["it", "italiano"], ["jv", "Jawa"], ["sw", "Kiswahili"], ["ht", "Kreyòl Ayisyen"], ["ku", "kurdî (kurmancî)"], ["la", "Latina"], ["lv", "latviešu"], ["lt", "lietuvių"], ["lb", "Lëtzebuergesch"], ["hu", "magyar"], ["mg", "Malagasy"], ["mt", "Malti"], ["ms", "Melayu"], ["mi", "Māori"], ["nl", "Nederlands"], ["no", "norsk"], ["ny", "Nyanja"], ["uz", "o‘zbek"], ["pl", "polski"], ["pt", "português"], ["ro", "română"], ["st", "Sesotho"], ["sq", "shqip"], ["sk", "slovenčina"], ["sl", "slovenščina"], ["sm", "Gagana Sāmoa"], ["so", "Soomaali"], ["fi", "suomi"], ["sv", "svenska"], ["vi", "Tiếng Việt"], ["tk", "türkmen dili"], ["tr", "Türkçe"], ["yo", "Èdè Yorùbá"], ["is", "íslenska"], ["cs", "čeština"], ["haw", "ʻŌlelo Hawaiʻi"], ["el", "Ελληνικά"], ["be", "беларуская"], ["bg", "български"], ["ky", "кыргызча"], ["mk", "македонски"], ["mn", "монгол"], ["ru", "русский"], ["sr", "српски"], ["tt", "татар"], ["tg", "тоҷикӣ"], ["uk", "українська"], ["kk", "қазақ тілі"], ["hy", "հայերեն"], ["yi", "ייִדיש"], ["he", "עברית"], ["ug", "ئۇيغۇرچە"], ["ur", "اردو"], ["ar", "العربية"], ["sd", "سنڌي"], ["fa", "فارسی"], ["ps", "پښتو"], ["ne", "नेपाली"], ["mr", "मराठी"], ["hi", "हिन्दी"], ["bn", "বাংলা"], ["pa", "ਪੰਜਾਬੀ"], ["gu", "ગુજરાતી"], ["or", "ଓଡ଼ିଆ"], ["ta", "தமிழ்"], ["te", "తెలుగు"], ["kn", "ಕನ್ನಡ"], ["ml", "മലയാളം"], ["si", "සිංහල"], ["th", "ไทย"], ["lo", "ລາວ"], ["my", "မြန်မာ"], ["ka", "ქართული"], ["am", "አማርኛ"], ["km", "ខ្មែរ"], ["zh-cn", "中文 (简体, 中国)"], ["zh-tw", "中文 (繁體, 台灣)"], ["ja", "日本語"], ["ko", "한국어"]];
const name = code => languages.find(l => l[0] === code)?.[1] ?? code;
export async function openTranslationSettings(player, back) {
    try {
        const prefs = getTranslationPreferences(player);
        const form = new ActionFormData().title(tr(K + "title"))
            .body(tr(K + "current", prefs.primary ? name(prefs.primary) : "—"))
            .button(tr(K + (prefs.enabled ? "disable" : "enable")))
            .button(tr(K + "primary"))
            .button(tr(K + "understood"))
            .button(tr(K + (prefs.showOriginal ? "hide_original" : "show_original")))
            .button(tr("rsp.settings.back"));
        const r = await form.show(player);
        if (r.canceled) return;
        const again = () => openTranslationSettings(player, back);
        switch (r.selection) {
            case 0:
                if (!prefs.primary) return reopen(() => chooseLanguage(player, again, true, true));
                player.setDynamicProperty(P + "enabled", !prefs.enabled); break;
            case 1: return reopen(() => chooseLanguage(player, again, true));
            case 2: return reopen(() => understoodMenu(player, again));
            case 3: player.setDynamicProperty(P + "show_original", !prefs.showOriginal); break;
            case 4: return reopen(back);
            default: return;
        }
        reopen(again);
    } catch (e) { reportError("Translation", e); }
}
async function chooseLanguage(player, back, primary, enable = false) {
    try {
        const prefs = getTranslationPreferences(player);
        const choices = languages.filter(([code]) => primary || !prefs.understood.has(code));
        const form = new ActionFormData().title(tr(K + (primary ? "primary" : "add")));
        for (const [, label] of choices) form.button(label);
        form.button(tr("rsp.settings.back"));
        const r = await form.show(player);
        const choice = !r.canceled && choices[r.selection];
        if (choice) {
            if (primary) {
                player.setDynamicProperty(P + "primary", choice[0]);
                if (enable) player.setDynamicProperty(P + "enabled", true);
            } else {
                const current = getTranslationPreferences(player);
                player.setDynamicProperty(P + "languages", JSON.stringify([...new Set([...current.understood, choice[0]])].filter(c => c && c !== current.primary)));
            }
        }
        reopen(back);
    } catch (e) { reportError("Translation language", e); }
}
async function understoodMenu(player, back) {
    try {
        const prefs = getTranslationPreferences(player);
        const extra = [...prefs.understood].filter(c => c && c !== prefs.primary);
        const form = new ActionFormData().title(tr(K + "understood"))
            .body({rawtext: [tr(K + "automatic"), {text: "\n" + [prefs.primary, ...extra].filter(Boolean).map(name).join("\n")}]})
            .button(tr(K + "add"));
        for (const code of extra) form.button(tr(K + "remove", name(code)));
        form.button(tr("rsp.settings.back"));
        const r = await form.show(player);
        const again = () => understoodMenu(player, back);
        if (r.canceled || r.selection === extra.length + 1) return reopen(back);
        if (r.selection === 0) return reopen(() => chooseLanguage(player, again, false));
        const selected = extra[r.selection - 1];
        if (selected) {
            const current = getTranslationPreferences(player);
            player.setDynamicProperty(P + "languages", JSON.stringify([...current.understood].filter(c => c && c !== selected && c !== current.primary)));
        }
        reopen(again);
    } catch (e) { reportError("Translation understood languages", e); }
}
