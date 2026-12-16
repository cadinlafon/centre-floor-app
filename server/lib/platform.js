// Lets the server code ask how many outbound requests this run has made. The Cloudflare
// Worker fills it in; elsewhere (local stand-ins and tests) there is no limit.
let probe = () => 0;
export const setRequestProbe = (fn) => { probe = fn; };
export const requestsUsed = () => probe();
