import "server-only";
import net from "node:net";

export type ScanResult =
  | { status: "clean" }
  | { status: "infected"; signature: string }
  | { status: "unavailable"; reason: string }
  | { status: "error"; reason: string };

export type ScannerStatus = { state: "not_configured" | "configured"; driver: string; reason?: string };

/** Honest scanner status for admin screens: unconfigured means uploads stay PENDING_SCAN. */
export function scannerStatus(): ScannerStatus {
  const driver = process.env.SCANNER_DRIVER ?? "";
  if (driver === "clamd") {
    return process.env.CLAMD_HOST
      ? { state: "configured", driver }
      : { state: "not_configured", driver, reason: "CLAMD_HOST is not set" };
  }
  return { state: "not_configured", driver: "none", reason: "No malware scanner configured (SCANNER_DRIVER)" };
}

function scanWithClamd(bytes: Buffer): Promise<ScanResult> {
  const host = process.env.CLAMD_HOST!;
  const port = Number(process.env.CLAMD_PORT ?? 3310);
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const chunks: Buffer[] = [];
    let settled = false;
    const done = (r: ScanResult) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(r);
    };
    socket.setTimeout(20_000, () => done({ status: "error", reason: "Scanner timed out" }));
    socket.on("error", (e) => done({ status: "unavailable", reason: `Scanner unreachable: ${e.message}` }));
    socket.on("data", (d) => chunks.push(d));
    socket.on("end", () => {
      const reply = Buffer.concat(chunks).toString().replace(/\0/g, "").trim();
      if (/OK$/.test(reply)) return done({ status: "clean" });
      const found = /: (.+) FOUND$/.exec(reply);
      if (found) return done({ status: "infected", signature: found[1]! });
      done({ status: "error", reason: "Unrecognised scanner response" });
    });
    socket.on("connect", () => {
      socket.write("zINSTREAM\0");
      const CHUNK = 64 * 1024;
      for (let i = 0; i < bytes.length; i += CHUNK) {
        const part = bytes.subarray(i, i + CHUNK);
        const len = Buffer.alloc(4);
        len.writeUInt32BE(part.length);
        socket.write(len);
        socket.write(part);
      }
      socket.write(Buffer.alloc(4));
    });
  });
}

/**
 * Scans uploaded bytes. With no scanner configured it returns `unavailable`, and callers must
 * leave the file in PENDING_SCAN: a file is never treated as clean without a scanner verdict.
 */
export async function scanUpload(bytes: Buffer): Promise<ScanResult> {
  const s = scannerStatus();
  if (s.state !== "configured") return { status: "unavailable", reason: s.reason ?? "Scanner not configured" };
  return scanWithClamd(bytes);
}
