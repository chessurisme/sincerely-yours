// Fetching a page someone named, without letting them point the server at
// anything inside the network it runs in (loopback, private ranges, the
// cloud's metadata address…).
//
// Two holes are closed here. An address can be written many ways
// ("[::ffff:7f00:1]" is 127.0.0.1), so addresses are checked with Node's own
// BlockList, which reads them all, not by matching text. And a name can
// answer with a public address when it's checked and a private one when it's
// fetched ("DNS rebinding"), so the check runs inside the connection itself,
// on the very address it connects to.
import { lookup as dnsLookup } from "node:dns";
import { BlockList, isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";

const blocked = new BlockList();
for (const [net, bits] of [
	["0.0.0.0", 8], // "this network"
	["10.0.0.0", 8],
	["100.64.0.0", 10], // carrier-grade NAT
	["127.0.0.0", 8],
	["169.254.0.0", 16], // link-local, the cloud's metadata address
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24], // documentation
	["192.168.0.0", 16],
	["198.18.0.0", 15], // benchmarking
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4], // multicast
	["240.0.0.0", 4], // reserved, and broadcast
]) blocked.addSubnet(net, bits, "ipv4");
for (const [net, bits] of [
	["::", 128],
	["::1", 128],
	["::", 96], // IPv4-compatible (::a.b.c.d)
	["::ffff:0:0:0", 96], // IPv4-translated (SIIT): an IPv4 address inside
	["64:ff9b::", 96], // NAT64: an IPv4 address inside
	["64:ff9b:1::", 48],
	["100::", 64], // discard
	["2001:db8::", 32], // documentation
	["2002::", 16], // 6to4: an IPv4 address inside
	["fc00::", 7], // unique local
	["fe80::", 10], // link-local
	["fec0::", 10], // old site-local
	["ff00::", 8], // multicast
]) blocked.addSubnet(net, bits, "ipv6");

/** True for an address the server must never fetch. ::ffff:… is read as the IPv4 inside it. */
export function privateAddress(ip) {
	const family = isIP(ip);
	if (!family) return true;
	return blocked.check(ip, family === 6 ? "ipv6" : "ipv4");
}

/** A URL the server may fetch, or null. A name is checked again when it's connected to. */
export async function safeUrl(raw) {
	let url;
	try {
		url = new URL(raw);
	} catch (_) {
		return null;
	}
	if (url.protocol !== "https:" && url.protocol !== "http:") return null;
	if (url.username || url.password) return null;
	const host = url.hostname.replace(/^\[|\]$/g, "");
	if (/^localhost$|\.(localhost|local|internal)$/i.test(host)) return null;
	if (isIP(host)) return privateAddress(host) ? null : url;
	// Looked up now too, so a private name is turned away with a clear answer.
	const addrs = await new Promise((resolve) => dnsLookup(host, { all: true }, (err, list) => resolve(err ? [] : list)));
	if (!addrs.length || addrs.some((a) => privateAddress(a.address))) return null;
	return url;
}

/** dns.lookup, but an answer with any private address fails the connection. */
function checkedLookup(hostname, options, callback) {
	dnsLookup(hostname, { ...options, all: true }, (err, list) => {
		if (err) return callback(err);
		if (!list.length || list.some((a) => privateAddress(a.address))) {
			const e = new Error(`${hostname} has a private address`);
			e.code = "EPRIVATEADDR";
			return callback(e);
		}
		if (options && options.all) return callback(null, list);
		callback(null, list[0].address, list[0].family);
	});
}

const agent = new Agent({ connect: { lookup: checkedLookup } });

/** fetch, through connections that only ever reach public addresses. */
export function safeFetch(url, init = {}) {
	return undiciFetch(url, { ...init, dispatcher: agent });
}
