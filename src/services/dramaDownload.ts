import muxjs from 'mux.js';

export function sanitizeDownloadFilename(name: string): string {
  const cleaned = String(name || 'ai-drama-episode')
    .replace(/[<>:"/\\|?*\u0000-\u001F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return cleaned || 'ai-drama-episode';
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
}

function resolvePlaylistLineUrl(line: string, baseUrl: string): string {
  try {
    return new URL(line, baseUrl).href;
  } catch {
    return line;
  }
}

function parseExtXMapUri(playlistText: string, baseUrl: string): string | null {
  const lines = playlistText.split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('#EXT-X-MAP:')) continue;
    const match = line.match(/URI="([^"]+)"/i);
    if (match?.[1]) {
      return resolvePlaylistLineUrl(match[1], baseUrl);
    }
  }
  return null;
}

function pickBestVariantPlaylistUrl(masterText: string, baseUrl: string): string | null {
  const lines = masterText.split(/\r?\n/);
  let bestBandwidth = -1;
  let bestUri: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const bandwidth = bwMatch ? Number(bwMatch[1]) : 0;

    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next) continue;
      if (next.startsWith('#')) continue;
      if (bandwidth >= bestBandwidth) {
        bestBandwidth = bandwidth;
        bestUri = resolvePlaylistLineUrl(next, baseUrl);
      }
      break;
    }
  }

  return bestUri;
}

function extractMediaSegmentUrls(playlistText: string, baseUrl: string): string[] {
  const urls: string[] = [];
  for (const raw of playlistText.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    urls.push(resolvePlaylistLineUrl(line, baseUrl));
  }
  return urls;
}

function looksLikeIsoBmff(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  const box = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  return (
    box === 'ftyp' ||
    box === 'styp' ||
    box === 'moov' ||
    box === 'sidx' ||
    box === 'moof'
  );
}

async function fetchBinaryWithProgress(
  url: string,
  signal: AbortSignal | undefined,
  onProgress?: (pct: number) => void
): Promise<{ bytes: Uint8Array<ArrayBuffer>; contentType: string }> {
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const total = Number(res.headers.get('content-length') || 0);

  if (!res.body || !total) {
    const ab = await res.arrayBuffer();
    onProgress?.(95);
    return { bytes: new Uint8Array(ab), contentType };
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      const copy = new Uint8Array(value.byteLength);
      copy.set(value);
      chunks.push(copy);
      loaded += copy.byteLength;
      onProgress?.(Math.min(95, Math.round((loaded / total) * 95)));
    }
  }

  const out = new Uint8Array(loaded);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes: out, contentType };
}

export async function downloadDramaEpisodeStream(params: {
  streamUrl: string;
  rawUrl?: string;
  filenameBase: string;
  signal?: AbortSignal;
  onProgress?: (percent: number, stage: string) => void;
}): Promise<void> {
  const { streamUrl, rawUrl = '', filenameBase, signal, onProgress } = params;
  const safeBase = sanitizeDownloadFilename(filenameBase);
  const absoluteStreamUrl = new URL(streamUrl, window.location.origin).href;
  const rawPathLower = rawUrl.toLowerCase().split(/[?#]/)[0] || '';
  const hintLower = `${rawUrl} ${streamUrl}`.toLowerCase();
  const hintedHls =
    !(/\.(?:mp4|m4v|webm)$/i.test(rawPathLower)) &&
    (hintLower.includes('.m3u8') ||
      hintLower.includes('mpegurl') ||
      /\/hls\/?$/i.test(rawPathLower));

  if (!hintedHls) {
    onProgress?.(5, 'Downloading');
    const first = await fetchBinaryWithProgress(absoluteStreamUrl, signal, (pct) =>
      onProgress?.(pct, 'Downloading')
    );

    // Inspect in case URL didn't end with .m3u8 but returned an HLS playlist
    const headStr = new TextDecoder().decode(first.bytes.slice(0, 16));
    const isActuallyHls =
      first.contentType.includes('mpegurl') || headStr.trimStart().startsWith('#EXTM3U');

    if (!isActuallyHls) {
      onProgress?.(100, 'Saving');
      const ext = first.contentType.includes('webm') ? 'webm' : 'mp4';
      triggerBrowserDownload(
        new Blob([first.bytes], { type: first.contentType || 'video/mp4' }),
        `${safeBase}.${ext}`
      );
      return;
    }

    const text = new TextDecoder().decode(first.bytes);
    await downloadParsedHlsPlaylist(text, absoluteStreamUrl, safeBase, signal, onProgress);
    return;
  }

  onProgress?.(3, 'Fetching playlist');
  const playlistRes = await fetch(absoluteStreamUrl, { signal });
  if (!playlistRes.ok) {
    throw new Error(`Playlist error (HTTP ${playlistRes.status})`);
  }
  const playlistText = await playlistRes.text();
  await downloadParsedHlsPlaylist(playlistText, absoluteStreamUrl, safeBase, signal, onProgress);
}

async function downloadParsedHlsPlaylist(
  initialPlaylistText: string,
  initialPlaylistUrl: string,
  safeBase: string,
  signal: AbortSignal | undefined,
  onProgress?: (percent: number, stage: string) => void
): Promise<void> {
  let mediaText = initialPlaylistText;
  let mediaUrl = initialPlaylistUrl;

  if (mediaText.includes('#EXT-X-STREAM-INF')) {
    const variantUrl = pickBestVariantPlaylistUrl(mediaText, mediaUrl);
    if (!variantUrl) {
      throw new Error('No playable stream variant found.');
    }
    const varRes = await fetch(variantUrl, { signal });
    if (!varRes.ok) {
      throw new Error(`Variant playlist error (HTTP ${varRes.status})`);
    }
    mediaText = await varRes.text();
    mediaUrl = variantUrl;
  }

  const initMapUrl = parseExtXMapUri(mediaText, mediaUrl);
  const segmentUrls = extractMediaSegmentUrls(mediaText, mediaUrl);
  if (segmentUrls.length === 0) {
    throw new Error('No video segments found in stream.');
  }

  let initBytes: Uint8Array<ArrayBuffer> | null = null;
  if (initMapUrl) {
    const mapRes = await fetch(initMapUrl, { signal });
    if (!mapRes.ok) {
      throw new Error(`Failed loading media header (HTTP ${mapRes.status})`);
    }
    initBytes = new Uint8Array(await mapRes.arrayBuffer());
  }

  const segmentBuffers: Uint8Array<ArrayBuffer>[] = new Array(segmentUrls.length);
  let completed = 0;
  let cursor = 0;
  const concurrency = Math.min(3, segmentUrls.length);

  onProgress?.(5, 'Downloading');

  const worker = async () => {
    while (true) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const idx = cursor++;
      if (idx >= segmentUrls.length) break;

      const segRes = await fetch(segmentUrls[idx], { signal });
      if (!segRes.ok) {
        throw new Error(`Segment ${idx + 1} failed (HTTP ${segRes.status})`);
      }
      segmentBuffers[idx] = new Uint8Array(await segRes.arrayBuffer());
      completed += 1;
      const pct = Math.min(90, 5 + Math.round((completed / segmentUrls.length) * 85));
      onProgress?.(pct, 'Downloading');
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  onProgress?.(94, 'Preparing MP4');

  const firstSeg = segmentBuffers[0];
  if (initBytes || (firstSeg && looksLikeIsoBmff(firstSeg))) {
    const parts: BlobPart[] = [];
    if (initBytes) parts.push(initBytes);
    for (const seg of segmentBuffers) {
      parts.push(seg);
    }
    onProgress?.(100, 'Saving');
    triggerBrowserDownload(new Blob(parts, { type: 'video/mp4' }), `${safeBase}.mp4`);
    return;
  }

  // Transmux MPEG-TS HLS segments into standard MP4 right in the browser
  const mp4Parts: BlobPart[] = [];
  let wroteInit = false;
  const transmuxer = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: true });

  transmuxer.on('data', (segment) => {
    if (!wroteInit && segment.initSegment && segment.initSegment.byteLength > 0) {
      const initCopy = new Uint8Array(segment.initSegment.byteLength);
      initCopy.set(segment.initSegment);
      mp4Parts.push(initCopy);
      wroteInit = true;
    }
    if (segment.data && segment.data.byteLength > 0) {
      const dataCopy = new Uint8Array(segment.data.byteLength);
      dataCopy.set(segment.data);
      mp4Parts.push(dataCopy);
    }
  });

  try {
    for (const seg of segmentBuffers) {
      transmuxer.push(seg);
    }
    transmuxer.flush();
  } finally {
    transmuxer.dispose();
  }

  onProgress?.(100, 'Saving');

  if (mp4Parts.length > 0) {
    triggerBrowserDownload(new Blob(mp4Parts, { type: 'video/mp4' }), `${safeBase}.mp4`);
  } else {
    triggerBrowserDownload(
      new Blob(segmentBuffers, { type: 'video/mp2t' }),
      `${safeBase}.ts`
    );
  }
}
