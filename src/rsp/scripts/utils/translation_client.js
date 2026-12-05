import { http, HttpRequest, HttpRequestMethod, HttpHeader } from "@minecraft/server-net";

export async function requestTranslation(message, targets) {
    const request = new HttpRequest("http://127.0.0.1:3002/translate");
    request.method = HttpRequestMethod.Post;
    request.headers = [new HttpHeader("Content-Type", "application/json")];
    request.body = JSON.stringify({ message, targets });
    request.timeout = 7;
    const response = await http.request(request);
    if (response.status !== 200) throw new Error(`HTTP ${response.status}`);
    return JSON.parse(response.body);
}
