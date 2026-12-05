const categories = new Map();

export function registerGuideCategory(category) {
    if (!category?.id || !category.title || !Array.isArray(category.pages)) {
        throw new Error("Invalid guide category");
    }
    categories.set(category.id, category);
}

export function getGuideCategories() {
    return [...categories.values()];
}
