import { secrets } from "@minecraft/server-admin";
import { http, HttpRequest, HttpRequestMethod, HttpHeader } from "@minecraft/server-net";
import { PLOT_CONFIG } from "./config.js";
async function request(path, body) {
    const secret = secrets.get("rsp_backend_authorization");
    if (!secret) throw new Error("Missing rsp_backend_authorization secret");
    const req = new HttpRequest(PLOT_CONFIG.backendUrl + path);
    req.method = body === undefined ? HttpRequestMethod.Get : HttpRequestMethod.Post;
    req.headers = [new HttpHeader("Authorization", secret), new HttpHeader("Content-Type", "application/json")];
    req.timeout = 7;
    if (body !== undefined) req.body = JSON.stringify(body);
    const response = await http.request(req);
    const data = JSON.parse(response.body);
    if (response.status !== 200) throw Object.assign(new Error(data.error ?? "Unknown error"), { status: response.status });
    return data;
}
export const fetchSnapshot = () => request("/plots/snapshot");
export const registerPlayer = username => request("/players/register", { username });
export const setClaimLimit = (username, limit) => request("/players/limit", { username, limit });
export const assignPlot = (username, x, z) => request("/plots/assign", { username, x, z });
export const claimPlot = (username, x, z) => request("/plots/claim", { username, x, z });
export const markGenerated = (x, z) => request("/plots/generated", { x, z });
export const setClaiming = enabled => request("/plots/claiming", { enabled });

export const unassignPlot = (x,z) => request("/plots/unassign", {x,z});
export const transferPlot = (username,x,z) => request("/plots/transfer", {username,x,z});
export const autoClaim = username => request("/plots/auto", {username});

export const setMember = (actor, username, x, z, role, admin=false) => request("/plots/member", {actor, username, x, z, role, admin});

export const mutateFlag = (body) => request("/plots/flag", body);

export const serverPlot = (x,z) => request("/plots/server",{x,z,admin:true});
