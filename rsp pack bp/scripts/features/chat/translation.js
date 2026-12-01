import { requestTranslation } from "../../utils/translation_client.js";

function language(value) {
    return typeof value === "string" ? value.trim().replaceAll("_", "-").toLowerCase() : "";
}

export function getTranslationPreferences(player) {
    const primary = language(player.getDynamicProperty("rsp:translation_primary"));
    let understood = [];
    try {
        const parsed = JSON.parse(player.getDynamicProperty("rsp:translation_languages") ?? "[]");
        if (Array.isArray(parsed)) understood = parsed.map(language).filter(Boolean);
    } catch {}
    return {
        enabled: player.getDynamicProperty("rsp:translation_enabled") === true && /^[a-z]{2,3}(?:-[a-z]{2,8})?$/.test(primary),
        primary,
        understood: new Set([primary, ...understood]),
        showOriginal: player.getDynamicProperty("rsp:translation_show_original") === true
    };
}

export async function processTranslation(context) {
    const prefs = context.translationPreferences;
    if (!prefs?.enabled || !context.translationRequest) return;
    const result = await context.translationRequest;
    if (!result || !result.source || prefs.understood.has(language(result.source))) return;
    const translated = result.translations?.[prefs.primary];
    if (result.errors?.[prefs.primary] || typeof translated !== "string" || !translated.trim() || translated === context.originalMessage) return;
    context.message = prefs.showOriginal ? `${translated} §7(${context.originalMessage})§r` : translated;
}
