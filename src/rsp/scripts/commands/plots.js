import { system, world } from "@minecraft/server";
import { getCommandPlayer, success, failure } from "../utils/helper_functions.js";
import { saveCurrentLocationAsBack } from "./back.js";
import { getKnownPlayer } from "../utils/known_players.js";
import { PLOT_CONFIG as config } from "../features/plots/config.js";
import { plotBounds } from "../features/plots/geometry.js";
import * as registry from "../features/plots/registry.js";
import * as storage from "../features/plots/storage.js";

import { plotMessage } from "../features/plots/messages.js";
import { roleFor, bypass, canManage } from "../features/plots/permissions.js";
import { getFlag, getFlagDefinition, listFlags, parseFlag } from "../features/plots/flags/registry.js";
const aliases = {c:"claim",auto:"auto",v:"visit",h:"home",l:"list",i:"info",a:"admin",t:"trust",add:"add",d:"deny",r:"remove",k:"kick",setowner:"setowner",flag:"flag"};
const errors = {"Not plot owner":"not_owner","Cannot change owner membership":"owner_membership","Public claiming disabled":"disabled","Claim limit reached":"limit_reached","Already owned":"owned","Unowned plot":"unowned","No available plots":"no_available","Unknown player":"unknown_player","Plot not registered as generated":"not_generated"};
let queue = Promise.resolve();
function tell(player,key,...args) {
    if (player.isValid) player.sendMessage(plotMessage(key,...args));
}
function known(name) {
    return name && (registry.getPlotPlayer(name)?.username ?? getKnownPlayer(name) ?? world.getAllPlayers().find(p=>p.name.toLowerCase()===name.toLowerCase())?.name);
}
function groups(name) { return registry.getOwnedGroups(name).sort((a,b)=>a.id-b.id); }
function label(group) { return group.cells.map(c=>`${c.x};${c.z}`).join(", "); }
function number(value) { return /^\d+$/.test(value ?? "1") ? Number(value ?? 1) : NaN; }
function teleport(player, cell) {
    const b = plotBounds(cell.x,cell.z);
    // Use the road outside the northern border, rather than teleport into an existing build.
    const destination = {x:(b.minX+b.maxX+1)/2,y:config.surfaceY+1,z:b.minZ-2.5};
    saveCurrentLocationAsBack(player);
    player.teleport(destination,{dimension:world.getDimension(config.dimension),checkForBlocks:true});
}
async function changed(player,key,args,operation) {
    const result = await operation();
    const ready = await registry.refreshAfterMutation();
    tell(player,key,...args(result));
    if (!ready) tell(player,"refresh_failed");
    return result;
}
async function execute(player,mode,arg,value,amount) {
    if (!player.isValid) return;
    if (mode === "setowner") { value = arg; arg = "transfer"; mode = "admin"; }
    if (mode === "admin" && !player.hasTag("plot_admin")) return tell(player,"no_permission");
    if (mode === "admin" && arg === "bypass") {
        const enabled = !player.hasTag("plot_bypass");
        if (enabled) player.addTag("plot_bypass"); else player.removeTag("plot_bypass");
        return tell(player, enabled ? "bypass_on" : "bypass_off");
    }
    if (!registry.isPlotRegistryReady()) return tell(player,"unavailable");
    const here = registry.getPlotAt(player.location,player.dimension.id);
    const current = () => {
        if (here.type !== "plot") { tell(player,"not_plot"); return false; }
        if (!here.cell?.generated) { tell(player,"not_generated"); return false; }
        return true;
    };
    if (mode === "flag") {
        if (!current()) return;
        if (!here.group) return tell(player,"unowned");
        if (arg === "list") {
            for (const id of listFlags()) tell(player,"flag_entry",id,JSON.stringify(getFlag(here.group,id)));
            return;
        }
        if (!["set","add","remove","info"].includes(arg)) return tell(player,"flag_usage");
        const def = getFlagDefinition(value);
        if (!def) return tell(player,"flag_unknown");
        if (arg === "info") {
            tell(player,"flag_entry",value,JSON.stringify(getFlag(here.group,value)));
            tell(player,"flag_default",JSON.stringify(def.default));
            return tell(player,`flag_desc_${value}`);
        }
        if (def.readOnly) return tell(player,"flag_readonly");
        if (!canManage(player,here.group) && !bypass(player)) return tell(player,"not_owner");
        let parsed;
        try {
            if (arg !== "remove" || amount !== undefined) parsed = parseFlag(value,amount);
            if ((arg === "add" || (arg === "remove" && amount !== undefined)) && def.type !== "list") throw new Error();
        } catch { return tell(player,"flag_invalid"); }
        return changed(player,"flag_changed",()=>[value],()=>storage.mutateFlag({actor:player.name,admin:bypass(player) || (here.group.owner_id === null && player.hasTag("plot_admin")),x:here.x,z:here.z,flag:value,operation:arg,value:parsed}));
    }
    if (mode === "claim" || mode === "auto") {
        if (!registry.isClaimingEnabled()) return tell(player,"disabled");
        if (mode === "claim" && !current()) return;
        await storage.registerPlayer(player.name);
        const result = await changed(player,"claimed",r=>[`${r.x};${r.z}`],()=>mode==="auto"?storage.autoClaim(player.name):storage.claimPlot(player.name,here.x,here.z));
        if (mode === "auto" && player.isValid) {
            try { teleport(player,result); } catch { tell(player,"teleport_failed"); }
        }
        return;
    }
    if (mode === "info") {
        if (!current()) return;
        if (!here.group) return tell(player,"info_unowned",here.key);
        const g = here.group;
        const roles = role => [...g.members.filter(m=>m.role===role).map(m=>registry.getOwnerName(m.player_id) ?? "?"), ...(g.wildcard===role?["*"]:[])].join(", ");
        const line = (key, value) => ({translate:`rsp.plots.info_${key}`,with:{rawtext:[value ? {text:String(value)} : {translate:"rsp.plots.none"}]}});
        const fields = {id:label(g),alias:g.alias,owner:g.owner_id === null ? "Server" : registry.getOwnerName(g.owner_id),trusted:roles("trusted"),members:roles("member"),denied:roles("denied"),flags:Object.entries(g.flags).map(([k,v])=>`${k}: ${JSON.stringify(v)}`).join(", "),size:`${config.plotSize} × ${config.plotSize}`};
        if (arg && Object.hasOwn(fields,arg)) return player.sendMessage(line(arg,fields[arg]));
        player.sendMessage({translate:"rsp.plots.info_header"});
        for (const [key,value] of Object.entries(fields)) player.sendMessage(line(key,value));
        return player.sendMessage({translate:"rsp.plots.info_footer"});
    }
    if (["home","visit","list"].includes(mode)) {
        const target = mode === "home" ? player.name : known(arg ?? (mode === "list" ? player.name : undefined));
        if (!target) return tell(player,"unknown_player");
        const owned = groups(target);
        if (!owned.length) return tell(player,"no_plots",target);
        if (mode === "list") {
            tell(player,"list",target,owned.length);
            owned.forEach((g,i)=>tell(player,"list_entry",i+1,label(g)));
            return;
        }
        const index = number(mode === "home" ? arg : value);
        const group = owned[index-1];
        if (!group?.cells.length) return tell(player,"invalid_number");
        if (!bypass(player) && roleFor(player,group)==="denied") return tell(player,"entry_denied");
        try { teleport(player,group.cells[0]); tell(player,"teleported",label(group)); }
        catch { tell(player,"teleport_failed"); }
        return;
    }
    if (mode === "kick") {
        if (!current()) return;
        if (!canManage(player,here.group)) return tell(player,"not_owner");
        const target = world.getAllPlayers().find(p=>p.name.toLowerCase()===arg?.toLowerCase());
        if (!target) return tell(player,"not_online");
        if (target.id===player.id || bypass(target)) return tell(player,"kick_protected");
        if (registry.getPlotAt(target.location,target.dimension.id).group?.id!==here.group.id) return tell(player,"not_here");
        try { teleport(target,here.cell); tell(target,"kicked"); tell(player,"kick_success",target.name); }
        catch { tell(player,"teleport_failed"); }
        return;
    }
    if (["trust","add","deny","remove"].includes(mode)) {
        if (!current()) return;
        if (!here.group) return tell(player,"unowned");
        if (!canManage(player,here.group)) return tell(player,"not_owner");
        const target = arg === "*" ? "*" : known(arg);
        if (!target) return tell(player,"unknown_player");
        const role = {trust:"trusted",add:"member",deny:"denied",remove:"remove"}[mode];
        if (target !== "*") await storage.registerPlayer(target);
        return changed(player,`membership_${mode}`,()=>[target],()=>storage.setMember(player.name,target,here.x,here.z,role,player.hasTag("plot_admin")));
    }
    if (mode !== "admin") return tell(player,"usage");
    if (arg === "claiming") {
        if (!["true","false"].includes(value)) return tell(player,"admin_usage");
        return changed(player,value==="true"?"claiming_on":"claiming_off",()=>[],()=>storage.setClaiming(value==="true"));
    }
    if (arg === "limit" || arg === "assign" || arg === "transfer") {
        const target = known(value);
        if (!target) return tell(player,"unknown_player");
        if (arg !== "limit" && !current()) return;
        if (arg === "limit" && (!/^\d+$/.test(amount ?? "") || Number(amount)>10000)) return tell(player,"invalid_limit");
        await storage.registerPlayer(target);
        if (arg === "limit") return changed(player,"limit_set",()=>[target,amount],()=>storage.setClaimLimit(target,Number(amount)));
        return changed(player,arg==="assign"?"assigned":"transferred",()=>[here.key,target],()=>arg==="assign"?storage.assignPlot(target,here.x,here.z):storage.transferPlot(target,here.x,here.z));
    }
    if (arg === "server") {
        if (!current()) return;
        return changed(player,"server_assigned",()=>[here.key],()=>storage.serverPlot(here.x,here.z));
    }
    if (arg === "unassign") {
        if (!current()) return;
        return changed(player,"unassigned",()=>[here.key],()=>storage.unassignPlot(here.x,here.z));
    }
    tell(player,"admin_usage");
}
export function handlePlotCommand(origin,mode,arg,value,amount) {
    const player = getCommandPlayer(origin);
    if (!player) return failure();
    system.run(()=>{
        queue = queue.then(()=>execute(player,mode,arg,value,amount)).catch(error=>{
            console.warn(`[Plots] ${error.stack ?? error}`);
            tell(player,errors[error.message] ?? errors[error.message?.replace(/^HTTP \d+: /, "")] ?? "error");
        });
    });
    return success();
}
export function handleShortPlotCommand(origin,mode,...args) { return handlePlotCommand(origin,aliases[mode],...args); }
