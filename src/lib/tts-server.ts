import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";

export interface TtsSpeakerItem {
  id: number;
  name: string;
  speakerName: string;
  styleName: string;
  shortName?: string;
}

export interface VoicevoxStatusResult {
  available: boolean;
  version: string | null;
  url: string;
  speakers: TtsSpeakerItem[];
  cacheCount: number;
  cacheSizeBytes: number;
}

export class EdgeTtsUnavailableError extends Error {
  constructor(message = "Edge Neural TTS tidak terjangkau (offline)") {
    super(message);
    this.name = "EdgeTtsUnavailableError";
  }
}

export class VoicevoxUnavailableError extends Error {
  constructor(message = "VOICEVOX Engine tidak terjangkau") {
    super(message);
    this.name = "VoicevoxUnavailableError";
  }
}

export const EDGE_JAPANESE_SPEAKERS: TtsSpeakerItem[] = [
  { id: 1, name: "Nanami — Wanita, Cerah & Natural", speakerName: "Nanami", styleName: "Natural", shortName: "ja-JP-NanamiNeural" },
  { id: 2, name: "Keita — Pria, Tenang & Jelas", speakerName: "Keita", styleName: "Natural", shortName: "ja-JP-KeitaNeural" },
];

export const DEFAULT_VOICEVOX_SPEAKERS: TtsSpeakerItem[] = [
  { id: 2, name: "四国めたん (ノーマル)", speakerName: "四国めたん", styleName: "ノーマル" },
  { id: 3, name: "ずんだもん (ノーマル)", speakerName: "ずんだもん", styleName: "ノーマル" },
  { id: 8, name: "春日部つむぎ (ノーマル)", speakerName: "春日部つむぎ", styleName: "ノーマル" },
  { id: 10, name: "雨晴はう (ノーマル)", speakerName: "雨晴はう", styleName: "ノーマル" },
  { id: 13, name: "青山龍星 (ノーマル)", speakerName: "青山龍星", styleName: "ノーマル" },
  { id: 14, name: "冥鳴ひまり (ノーマル)", speakerName: "冥鳴ひまり", styleName: "ノーマル" },
];

export function getVoicevoxBaseUrl(): string {
  const raw = process.env.VOICEVOX_URL?.trim() || "http://127.0.0.1:50021";
  return raw.replace(/\/+$/, "");
}

export function getTtsCacheDir(): string {
  const baseDir =
    process.env.NGAPAL_DATA_DIR?.trim() ||
    (process.env.VERCEL ? path.join(os.tmpdir(), "ngapal-jepang") : process.cwd());
  return path.join(baseDir, "data", "tts-cache");
}

function getCacheFilePath(
  engine: "edge" | "voicevox",
  text: string,
  speakerId: number
): string {
  const ext = engine === "edge" ? "mp3" : "wav";
  const hash = crypto
    .createHash("sha256")
    .update(`${engine}:${speakerId}:${text}`)
    .digest("hex");
  return path.join(getTtsCacheDir(), `${hash}.${ext}`);
}

function isAudioCacheFile(name: string): boolean {
  return name.endsWith(".mp3") || name.endsWith(".wav");
}

export async function getCacheStats(): Promise<{
  cacheCount: number;
  cacheSizeBytes: number;
}> {
  const dir = getTtsCacheDir();
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    let cacheCount = 0;
    let cacheSizeBytes = 0;

    for (const entry of entries) {
      if (!entry.isFile() || !isAudioCacheFile(entry.name)) continue;
      cacheCount += 1;
      try {
        const stat = await fs.stat(path.join(dir, entry.name));
        cacheSizeBytes += stat.size;
      } catch {
        // Ignore transient file removal
      }
    }

    return { cacheCount, cacheSizeBytes };
  } catch {
    return { cacheCount: 0, cacheSizeBytes: 0 };
  }
}

export async function clearTtsCache(): Promise<{
  deletedCount: number;
  cacheCount: number;
  cacheSizeBytes: number;
}> {
  const dir = getTtsCacheDir();
  let deletedCount = 0;
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !isAudioCacheFile(entry.name)) continue;
      try {
        await fs.unlink(path.join(dir, entry.name));
        deletedCount += 1;
      } catch {
        // Ignore individual unlink error
      }
    }
  } catch {
    // Directory may not exist yet
  }

  return { deletedCount, cacheCount: 0, cacheSizeBytes: 0 };
}

interface RawVoicevoxSpeaker {
  name: string;
  styles: Array<{ id: number; name: string }>;
}

export async function checkVoicevoxStatus(): Promise<VoicevoxStatusResult> {
  const url = getVoicevoxBaseUrl();
  const stats = await getCacheStats();

  try {
    const versionRes = await fetch(`${url}/version`, {
      signal: AbortSignal.timeout(1200),
      cache: "no-store",
    });
    if (!versionRes.ok) {
      return {
        available: false,
        version: null,
        url,
        speakers: [],
        ...stats,
      };
    }

    const version = (await versionRes.text()).replace(/^"|"$/g, "").trim();

    let speakers: TtsSpeakerItem[] = [];
    try {
      const speakersRes = await fetch(`${url}/speakers`, {
        signal: AbortSignal.timeout(2000),
        cache: "no-store",
      });
      if (speakersRes.ok) {
        const rawSpeakers = (await speakersRes.json()) as RawVoicevoxSpeaker[];
        speakers = rawSpeakers.flatMap((sp) =>
          (sp.styles ?? []).map((st) => ({
            id: st.id,
            name: `${sp.name} (${st.name})`,
            speakerName: sp.name,
            styleName: st.name,
          }))
        );
      }
    } catch {
      speakers = [];
    }

    return {
      available: true,
      version: version || "unknown",
      url,
      speakers,
      ...stats,
    };
  } catch {
    return {
      available: false,
      version: null,
      url,
      speakers: [],
      ...stats,
    };
  }
}

async function writeCacheAtomic(filePath: string, buffer: Buffer): Promise<void> {
  try {
    const dir = getTtsCacheDir();
    await fs.mkdir(dir, { recursive: true });
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, buffer);
    await fs.rename(tmpPath, filePath);
  } catch (cacheErr) {
    console.warn("Failed to write TTS cache:", cacheErr);
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

async function synthesizeEdgeMp3(
  text: string,
  speakerId: number
): Promise<Buffer> {
  const voiceItem =
    EDGE_JAPANESE_SPEAKERS.find((s) => s.id === speakerId) ??
    EDGE_JAPANESE_SPEAKERS[0];
  const voiceShortName = voiceItem.shortName ?? "ja-JP-NanamiNeural";

  const tts = new MsEdgeTTS({
    connectionTimeoutMs: 6000,
    synthesisTimeoutMs: 12000,
  });

  try {
    await tts.setMetadata(
      voiceShortName,
      OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3
    );

    const { audioStream } = tts.toStream(escapeXml(text));
    const chunks: Buffer[] = [];

    await new Promise<void>((resolve, reject) => {
      audioStream.on("data", (chunk: Buffer) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      audioStream.on("end", () => resolve());
      audioStream.on("close", () => resolve());
      audioStream.on("error", (err: Error) => reject(err));
    });

    const buffer = Buffer.concat(chunks);
    if (buffer.byteLength === 0) {
      throw new EdgeTtsUnavailableError("Edge TTS menghasilkan audio kosong");
    }
    return buffer;
  } catch (err) {
    if (err instanceof EdgeTtsUnavailableError) throw err;
    throw new EdgeTtsUnavailableError(
      err instanceof Error ? err.message : "Edge TTS gagal terhubung"
    );
  } finally {
    try {
      tts.close();
    } catch {
      // Ignore close error
    }
  }
}

export async function synthesizeTtsAudio(
  engine: "edge" | "voicevox",
  text: string,
  speakerId: number
): Promise<{ buffer: Buffer; contentType: string; cacheHit: boolean }> {
  const filePath = getCacheFilePath(engine, text, speakerId);
  const contentType = engine === "edge" ? "audio/mpeg" : "audio/wav";

  try {
    const cached = await fs.readFile(filePath);
    if (cached.byteLength > 64) {
      return { buffer: cached, contentType, cacheHit: true };
    }
  } catch {
    // Cache miss
  }

  if (engine === "edge") {
    const mp3Buffer = await synthesizeEdgeMp3(text, speakerId);
    await writeCacheAtomic(filePath, mp3Buffer);
    return { buffer: mp3Buffer, contentType, cacheHit: false };
  }

  const baseUrl = getVoicevoxBaseUrl();

  let audioQueryJson: unknown;
  try {
    const queryUrl = new URL(`${baseUrl}/audio_query`);
    queryUrl.searchParams.set("text", text);
    queryUrl.searchParams.set("speaker", String(speakerId));

    const queryRes = await fetch(queryUrl.toString(), {
      method: "POST",
      signal: AbortSignal.timeout(10000),
    });
    if (!queryRes.ok) {
      throw new VoicevoxUnavailableError(
        `VOICEVOX audio_query gagal (${queryRes.status})`
      );
    }
    audioQueryJson = await queryRes.json();
  } catch (err) {
    if (err instanceof VoicevoxUnavailableError) throw err;
    throw new VoicevoxUnavailableError("VOICEVOX Engine tidak aktif");
  }

  let wavBuffer: Buffer;
  try {
    const synthUrl = new URL(`${baseUrl}/synthesis`);
    synthUrl.searchParams.set("speaker", String(speakerId));

    const synthRes = await fetch(synthUrl.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(audioQueryJson),
      signal: AbortSignal.timeout(15000),
    });
    if (!synthRes.ok) {
      throw new VoicevoxUnavailableError(
        `VOICEVOX synthesis gagal (${synthRes.status})`
      );
    }
    const arrayBuffer = await synthRes.arrayBuffer();
    wavBuffer = Buffer.from(arrayBuffer);
  } catch (err) {
    if (err instanceof VoicevoxUnavailableError) throw err;
    throw new VoicevoxUnavailableError("Gagal melakukan sintesis audio VOICEVOX");
  }

  await writeCacheAtomic(filePath, wavBuffer);
  return { buffer: wavBuffer, contentType, cacheHit: false };
}
