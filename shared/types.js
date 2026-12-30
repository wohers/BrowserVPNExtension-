/** @typedef {{type:'http'|'https'|'socks4'|'socks5'|'vless', host:string, port:number, name:string, auth?:string, secret?:string, health?:Health}} ProxyEntry */
/** @typedef {{alive:boolean, latencyMs:number|null, exitIp:string, checkedAt:number}} Health */
export {};
