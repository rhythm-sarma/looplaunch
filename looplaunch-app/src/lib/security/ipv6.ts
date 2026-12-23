/**
 * The eight 16-bit groups of an IPv6 address, with "::" filled in and an IPv4 ending turned into
 * two groups: "64:ff9b::10.0.0.5" is [0x64, 0xff9b, 0, 0, 0, 0, 0x0a00, 0x0005].
 * Expects a valid address (check it with isIP first).
 */
export function ipv6Groups(address: string): number[] {
  const read = (part: string) =>
    part
      .split(":")
      .filter(Boolean)
      .flatMap((group) => {
        if (!group.includes(".")) return parseInt(group, 16);
        const [a, b, c, d] = group.split(".").map(Number);
        return [a * 256 + b, c * 256 + d];
      });
  const [start, end = []] = address.split("::").map(read);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

/** The IPv4 address an IPv6 one only stands in for (::ffff:1.2.3.4, or NAT64's 64:ff9b::1.2.3.4), or null. */
export function wrappedIPv4(groups: number[]): string | null {
  const prefix = groups.slice(0, 6).map((group) => group.toString(16)).join(":");
  if (prefix !== "0:0:0:0:0:ffff" && prefix !== "64:ff9b:0:0:0:0") return null;
  return groups.slice(6).flatMap((group) => [group >> 8, group & 255]).join(".");
}
