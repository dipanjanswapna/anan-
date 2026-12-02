import { isIP } from "node:net";

/**
 * Resolve the client address for rate limiting without trusting arbitrary
 * proxy headers.
 *
 * `X-Forwarded-For` is only consulted when the operator has declared both the
 * trusted proxy network(s) and how many proxies sit in front of the API. The
 * header is ignored entirely otherwise, so a direct caller cannot pick its own
 * rate-limit identity by sending `X-Forwarded-For`.
 */
export type ClientIpOptions = {
  trustedProxyCidrs?: readonly string[];
  trustedProxyHops?: number;
};

export type ParsedCidr = { base: bigint; prefix: number; bits: 32 | 128 };

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const byte = Number(part);
    if (byte > 255) return null;
    value = (value << 8n) | BigInt(byte);
  }
  return value;
}

function ipv6ToBigInt(input: string): bigint | null {
  let ip = input;
  const lastColon = ip.lastIndexOf(":");
  const maybeV4 = ip.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    const v4 = ipv4ToBigInt(maybeV4);
    if (v4 === null) return null;
    const high = (v4 >> 16n).toString(16);
    const low = (v4 & 0xffffn).toString(16);
    ip = `${ip.slice(0, lastColon + 1)}${high}:${low}`;
  }
  const halves = ip.split("::");
  if (halves.length > 2) return null;
  const headGroups = halves[0] === "" ? [] : halves[0].split(":");
  const tailGroups = halves.length === 2 ? (halves[1] === "" ? [] : halves[1].split(":")) : [];
  const missing = 8 - headGroups.length - tailGroups.length;
  if (halves.length === 1 && headGroups.length !== 8) return null;
  if (missing < 0) return null;
  const groups = [...headGroups, ...Array.from({ length: missing }, () => "0"), ...tailGroups];
  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(Number.parseInt(group, 16));
  }
  return value;
}

/** Normalize an address (brackets, port, zone id, IPv4-mapped IPv6). */
export function normalizeIp(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let value = raw.trim();
  if (!value) return null;
  if (value.startsWith("[")) {
    const end = value.indexOf("]");
    if (end === -1) return null;
    value = value.slice(1, end);
  } else if (value.split(":").length === 2 && value.includes(".")) {
    // "203.0.113.7:41234" — a plain IPv4 socket address carrying a port.
    value = value.split(":")[0];
  }
  if (value.includes("%")) value = value.split("%")[0];
  const family = isIP(value);
  if (family === 4) return value;
  if (family === 6) {
    const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(value);
    return mapped ? mapped[1] : value.toLowerCase();
  }
  return null;
}

export function parseCidr(raw: string): ParsedCidr | null {
  const [address, prefixRaw] = raw.trim().split("/");
  const normalized = normalizeIp(address);
  if (!normalized) return null;
  const family = isIP(normalized);
  const bits = family === 4 ? 32 : 128;
  const prefix = prefixRaw === undefined ? bits : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return null;
  const value = family === 4 ? ipv4ToBigInt(normalized) : ipv6ToBigInt(normalized);
  if (value === null) return null;
  const hostBits = BigInt(bits - prefix);
  return { base: hostBits === 0n ? value : (value >> hostBits) << hostBits, prefix, bits };
}

export function ipInCidr(ip: string, cidr: ParsedCidr): boolean {
  const normalized = normalizeIp(ip);
  if (!normalized) return false;
  const family = isIP(normalized);
  if ((family === 4 ? 32 : 128) !== cidr.bits) return false;
  const value = family === 4 ? ipv4ToBigInt(normalized) : ipv6ToBigInt(normalized);
  if (value === null) return false;
  const hostBits = BigInt(cidr.bits - cidr.prefix);
  return (hostBits === 0n ? value : (value >> hostBits) << hostBits) === cidr.base;
}

function parseTrustedCidrs(entries: readonly string[] | undefined): ParsedCidr[] {
  return (entries ?? [])
    .flatMap((entry) => String(entry).split(","))
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(parseCidr)
    .filter((cidr): cidr is ParsedCidr => cidr !== null);
}

export function resolveClientIp(
  peerAddress: string | null | undefined,
  forwardedFor: string | string[] | undefined,
  options: ClientIpOptions = {},
): string | null {
  const peer = normalizeIp(peerAddress);
  if (!peer) return null;

  const hops = Math.max(0, Math.trunc(options.trustedProxyHops ?? 0));
  const trusted = parseTrustedCidrs(options.trustedProxyCidrs);
  // No declared proxy trust means the socket peer is the only identity we can
  // believe. This is the safe default and blocks header spoofing outright.
  if (hops === 0 || trusted.length === 0) return peer;

  const header = Array.isArray(forwardedFor) ? forwardedFor.join(",") : forwardedFor;
  if (!header) return peer;
  const forwarded = header
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
  const chain = [...forwarded, peer];
  if (chain.length < hops + 1) return peer;

  // Every hop we are configured to trust must really belong to the trusted
  // proxy network; otherwise the header cannot be attributed and the peer wins.
  const trustedPath = chain.slice(chain.length - hops);
  if (!trustedPath.every((address) => trusted.some((cidr) => ipInCidr(address, cidr)))) {
    return peer;
  }
  return normalizeIp(chain[chain.length - hops - 1]) ?? peer;
}
