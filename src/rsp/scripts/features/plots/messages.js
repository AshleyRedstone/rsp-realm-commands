export function plotMessage(key, ...args) {
    return {rawtext:[{translate:"rsp.plots.prefix"},{translate:`rsp.plots.${key}`,with:args.map(String)}]};
}
