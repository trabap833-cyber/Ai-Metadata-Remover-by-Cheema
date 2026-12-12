import type { DetectedMetadataSummary } from '../types/photo';

export interface PreservedProvenance {
  jpegApp11Segments: Uint8Array[];
  jpegProvenanceXmp: Uint8Array | null;
  pngCabxChunks: Uint8Array[];
  pngProvenanceItxtPayloads: Array<{ keyword: string; text: string }>;
}

export interface MetadataAnalysisResult {
  summary: DetectedMetadataSummary;
  preserved: PreservedProvenance;
}

const textDecoder = new TextDecoder('utf-8', { fatal: false });
const textEncoder = new TextEncoder();

// Standard PNG CRC32 table
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readAscii(bytes: Uint8Array, start: number, len: number): string {
  const end = Math.min(bytes.length, start + len);
  let out = '';
  for (let i = start; i < end; i++) {
    const ch = bytes[i];
    if (ch === 0) break;
    if (ch >= 32 && ch <= 126) out += String.fromCharCode(ch);
  }
  return out.trim();
}

function containsProvenanceOrAiSignal(text: string): {
  hasC2pa: boolean;
  hasAiDisclosure: boolean;
} {
  const lower = text.toLowerCase();
  const hasC2pa =
    lower.includes('c2pa') ||
    lower.includes('jumb') ||
    lower.includes('contentcredentials') ||
    lower.includes('urn:c2pa') ||
    lower.includes('cai:claim');

  const hasAiDisclosure =
    lower.includes('trainedalgorithmicmedia') ||
    lower.includes('compositewithtrainedalgorithmicmedia') ||
    lower.includes('digitalsourcetype') ||
    lower.includes('ai_generative') ||
    lower.includes('aigenerated') ||
    lower.includes('generative_ai') ||
    lower.includes('c2pa.ai_');

  return { hasC2pa, hasAiDisclosure };
}

/**
 * Extracts only provenance/AI-disclosure assertions from an XMP block while removing
 * personal GPS, camera serial numbers, creator contacts, and device identifiers.
 */
function sanitizeXmpKeepProvenance(rawXmp: string): string | null {
  const signals = containsProvenanceOrAiSignal(rawXmp);
  if (!signals.hasC2pa && !signals.hasAiDisclosure) {
    return null;
  }

  let cleaned = rawXmp
    // Remove personal GPS & location tags from XMP
    .replace(/<exif:GPS[^>]*>[\s\S]*?<\/exif:GPS[^>]*>/gi, '')
    .replace(/exif:GPS[A-Za-z0-9]+="[^"]*"/gi, '')
    .replace(/<photoshop:(City|State|Country|Credit|Source|AuthorsPosition|CaptionWriter)[^>]*>[\s\S]*?<\/photoshop:\1>/gi, '')
    .replace(/<Iptc4xmpCore:[^>]*>[\s\S]*?<\/Iptc4xmpCore:[^>]*>/gi, '')
    .replace(/<dc:creator>[\s\S]*?<\/dc:creator>/gi, '')
    .replace(/<aux:(SerialNumber|LensSerialNumber|OwnerName|CameraSerialNumber)[^>]*>[\s\S]*?<\/aux:\1>/gi, '')
    .replace(/aux:(SerialNumber|LensSerialNumber|OwnerName|CameraSerialNumber)="[^"]*"/gi, '')
    .replace(/<tiff:(Make|Model)[^>]*>[\s\S]*?<\/tiff:\1>/gi, '')
    .replace(/tiff:(Make|Model)="[^"]*"/gi, '');

  // Ensure it remains well-formed enough for parsers searching provenance URIs
  cleaned = cleaned.replace(/\n{3,}/g, '\n');
  return cleaned;
}

function readU16(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 2 > view.byteLength) return 0;
  return view.getUint16(offset, littleEndian);
}

function readU32(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 4 > view.byteLength) return 0;
  return view.getUint32(offset, littleEndian);
}

function readExifAsciiValue(
  bytes: Uint8Array,
  tiffStart: number,
  count: number,
  valueOrOffset: number,
  littleEndian: boolean,
  entryOffset: number
): string {
  if (count <= 0 || count > 512) return '';
  if (count <= 4) {
    return readAscii(bytes, entryOffset + 8, count);
  }
  const absOffset = tiffStart + valueOrOffset;
  if (absOffset < 0 || absOffset + count > bytes.length) return '';
  return readAscii(bytes, absOffset, count);
}

function parseTiffExif(
  bytes: Uint8Array,
  tiffStart: number
): {
  hasGps: boolean;
  cameraMake: string | null;
  cameraModel: string | null;
  software: string | null;
  dateTaken: string | null;
  tagCount: number;
} {
  const result = {
    hasGps: false,
    cameraMake: null as string | null,
    cameraModel: null as string | null,
    software: null as string | null,
    dateTaken: null as string | null,
    tagCount: 0,
  };

  if (tiffStart + 8 > bytes.length) return result;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const byteOrder = readU16(view, tiffStart, false);
  const littleEndian = byteOrder === 0x4949; // 'II'
  if (!littleEndian && byteOrder !== 0x4d4d) return result;

  const firstIfdOffset = readU32(view, tiffStart + 4, littleEndian);
  const ifd0Start = tiffStart + firstIfdOffset;
  if (ifd0Start + 2 > bytes.length) return result;

  const numEntries = Math.min(readU16(view, ifd0Start, littleEndian), 120);
  result.tagCount += numEntries;

  let exifIfdOffset = 0;

  for (let i = 0; i < numEntries; i++) {
    const entryOffset = ifd0Start + 2 + i * 12;
    if (entryOffset + 12 > bytes.length) break;

    const tag = readU16(view, entryOffset, littleEndian);
    const type = readU16(view, entryOffset + 2, littleEndian);
    const count = readU32(view, entryOffset + 4, littleEndian);
    const valOffset = readU32(view, entryOffset + 8, littleEndian);

    if (tag === 0x8825) {
      // GPSInfoIFDPointer
      result.hasGps = true;
    } else if (tag === 0x8769) {
      exifIfdOffset = valOffset;
    } else if (type === 2) {
      const str = readExifAsciiValue(bytes, tiffStart, count, valOffset, littleEndian, entryOffset);
      if (tag === 0x010f && str) result.cameraMake = str;
      if (tag === 0x0110 && str) result.cameraModel = str;
      if (tag === 0x0131 && str) result.software = str;
      if (tag === 0x0132 && str) result.dateTaken = str;
    }
  }

  if (exifIfdOffset > 0) {
    const exifStart = tiffStart + exifIfdOffset;
    if (exifStart + 2 <= bytes.length) {
      const exifEntries = Math.min(readU16(view, exifStart, littleEndian), 140);
      result.tagCount += exifEntries;
      for (let i = 0; i < exifEntries; i++) {
        const entryOffset = exifStart + 2 + i * 12;
        if (entryOffset + 12 > bytes.length) break;
        const tag = readU16(view, entryOffset, littleEndian);
        const type = readU16(view, entryOffset + 2, littleEndian);
        const count = readU32(view, entryOffset + 4, littleEndian);
        const valOffset = readU32(view, entryOffset + 8, littleEndian);
        if (tag === 0x9003 && type === 2 && !result.dateTaken) {
          const dt = readExifAsciiValue(bytes, tiffStart, count, valOffset, littleEndian, entryOffset);
          if (dt) result.dateTaken = dt;
        }
      }
    }
  }

  return result;
}

function analyzeJpeg(bytes: Uint8Array): MetadataAnalysisResult {
  const removedFields = new Set<string>();
  const preservedSignals = new Set<string>();
  const jpegApp11Segments: Uint8Array[] = [];
  let jpegProvenanceXmp: Uint8Array | null = null;

  let hasExif = false;
  let hasGps = false;
  let hasCameraInfo = false;
  let hasDeviceOrSoftwareInfo = false;
  let hasIptcOrComments = false;
  let hasC2paCredentials = false;
  let hasAiDisclosureSignal = false;

  let cameraMake: string | null = null;
  let cameraModel: string | null = null;
  let softwareTag: string | null = null;
  let dateTaken: string | null = null;
  let strippedTagCount = 0;

  let offset = 2; // Skip 0xFFD8
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset++;
      continue;
    }

    // Skip fill 0xFF bytes
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    // Start of Scan (0xDA) or End of Image (0xD9) -> image bitstream starts
    if (marker === 0xda || marker === 0xd9) {
      break;
    }
    // Standalone markers without length
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }

    if (offset + 2 > bytes.length) break;
    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    if (segLen < 2 || offset + segLen > bytes.length) break;

    const payloadStart = offset + 2;
    const payloadEnd = offset + segLen;
    const payload = bytes.subarray(payloadStart, payloadEnd);

    if (marker === 0xe1) {
      // APP1: EXIF or XMP
      const header6 = readAscii(payload, 0, 6);
      if (header6 === 'Exif') {
        hasExif = true;
        const tiffInfo = parseTiffExif(bytes, payloadStart + 6);
        strippedTagCount += Math.max(tiffInfo.tagCount, 4);

        if (tiffInfo.hasGps) {
          hasGps = true;
          removedFields.add('GPS location coordinates');
        }
        if (tiffInfo.cameraMake || tiffInfo.cameraModel) {
          hasCameraInfo = true;
          cameraMake = tiffInfo.cameraMake;
          cameraModel = tiffInfo.cameraModel;
          removedFields.add('Camera make, model & lens info');
        }
        if (tiffInfo.software) {
          hasDeviceOrSoftwareInfo = true;
          softwareTag = tiffInfo.software;
          removedFields.add('Device & software identifiers');
        }
        if (tiffInfo.dateTaken) {
          dateTaken = tiffInfo.dateTaken;
          removedFields.add('Capture timestamp & timezone');
        }
        removedFields.add('EXIF camera & sensor telemetry');
      } else {
        const xmpHeader = textDecoder.decode(payload.subarray(0, Math.min(36, payload.length)));
        if (xmpHeader.includes('ns.adobe.com/xap/1.0/')) {
          const xmpBody = textDecoder.decode(payload.subarray(29));
          const sig = containsProvenanceOrAiSignal(xmpBody);
          if (sig.hasC2pa || sig.hasAiDisclosure) {
            if (sig.hasC2pa) {
              hasC2paCredentials = true;
              preservedSignals.add('C2PA Content Credentials provenance');
            }
            if (sig.hasAiDisclosure) {
              hasAiDisclosureSignal = true;
              preservedSignals.add('AI-generated content disclosure (DigitalSourceType)');
            }
            const sanitized = sanitizeXmpKeepProvenance(xmpBody);
            if (sanitized) {
              const prefix = textEncoder.encode('http://ns.adobe.com/xap/1.0/\0');
              const bodyBytes = textEncoder.encode(sanitized);
              const fullPayload = new Uint8Array(prefix.length + bodyBytes.length);
              fullPayload.set(prefix, 0);
              fullPayload.set(bodyBytes, prefix.length);
              if (fullPayload.length <= 65530) {
                jpegProvenanceXmp = fullPayload;
              }
            }
          } else {
            hasDeviceOrSoftwareInfo = true;
            strippedTagCount += 3;
            removedFields.add('XMP personal & editing history');
          }
        }
      }
    } else if (marker === 0xeb) {
      // APP11: JUMBF / C2PA Content Credentials
      const head = textDecoder.decode(payload.subarray(0, Math.min(64, payload.length)));
      const sig = containsProvenanceOrAiSignal(head);
      if (sig.hasC2pa || head.includes('JP')) {
        hasC2paCredentials = true;
        preservedSignals.add('C2PA JUMBF manifest segment');
        // Store complete segment including FF EB and length
        const fullSeg = new Uint8Array(2 + segLen);
        fullSeg[0] = 0xff;
        fullSeg[1] = 0xeb;
        fullSeg.set(bytes.subarray(offset, payloadEnd), 2);
        jpegApp11Segments.push(fullSeg);
      }
    } else if (marker === 0xed) {
      // APP13: IPTC / Photoshop
      hasIptcOrComments = true;
      strippedTagCount += 4;
      removedFields.add('IPTC author, location & caption metadata');
    } else if (marker === 0xfe) {
      // COM: JPEG Comment
      hasIptcOrComments = true;
      strippedTagCount += 1;
      removedFields.add('Embedded file comments');
    } else if (marker >= 0xe3 && marker <= 0xef && marker !== 0xeb && marker !== 0xed) {
      hasDeviceOrSoftwareInfo = true;
      strippedTagCount += 1;
      removedFields.add('Proprietary device app segments');
    }

    offset = payloadEnd;
  }

  const cameraMakeModel = [cameraMake, cameraModel].filter(Boolean).join(' ') || null;

  return {
    summary: {
      format: 'JPEG',
      hasExif,
      hasGps,
      hasCameraInfo,
      hasDeviceOrSoftwareInfo,
      hasIptcOrComments,
      cameraMakeModel,
      softwareTag,
      dateTaken,
      gpsSummary: hasGps ? 'GPS coordinates detected & stripped' : null,
      strippedTagCount,
      removedFields: Array.from(removedFields),
      hasC2paCredentials,
      hasAiDisclosureSignal,
      preservedSignals: Array.from(preservedSignals),
    },
    preserved: {
      jpegApp11Segments,
      jpegProvenanceXmp,
      pngCabxChunks: [],
      pngProvenanceItxtPayloads: [],
    },
  };
}

function analyzePng(bytes: Uint8Array): MetadataAnalysisResult {
  const removedFields = new Set<string>();
  const preservedSignals = new Set<string>();
  const pngCabxChunks: Uint8Array[] = [];
  const pngProvenanceItxtPayloads: Array<{ keyword: string; text: string }> = [];

  let hasExif = false;
  let hasGps = false;
  let hasCameraInfo = false;
  let hasDeviceOrSoftwareInfo = false;
  let hasIptcOrComments = false;
  let hasC2paCredentials = false;
  let hasAiDisclosureSignal = false;
  let cameraMakeModel: string | null = null;
  let softwareTag: string | null = null;
  let dateTaken: string | null = null;
  let strippedTagCount = 0;

  let offset = 8; // Skip 8-byte PNG signature
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset, false);
    const type = readAscii(bytes, offset + 4, 4);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) break;

    const chunkData = bytes.subarray(dataStart, dataEnd);

    if (type === 'eXIf') {
      hasExif = true;
      const tiffInfo = parseTiffExif(bytes, dataStart);
      strippedTagCount += Math.max(tiffInfo.tagCount, 4);
      if (tiffInfo.hasGps) {
        hasGps = true;
        removedFields.add('GPS location coordinates');
      }
      if (tiffInfo.cameraMake || tiffInfo.cameraModel) {
        hasCameraInfo = true;
        cameraMakeModel = [tiffInfo.cameraMake, tiffInfo.cameraModel].filter(Boolean).join(' ') || null;
        removedFields.add('Camera make & model');
      }
      if (tiffInfo.software) {
        hasDeviceOrSoftwareInfo = true;
        softwareTag = tiffInfo.software;
        removedFields.add('Device & software identifiers');
      }
      if (tiffInfo.dateTaken) {
        dateTaken = tiffInfo.dateTaken;
        removedFields.add('Capture timestamp');
      }
      removedFields.add('PNG eXIf metadata chunk');
    } else if (type === 'caBX') {
      // C2PA Content Credentials chunk in PNG
      hasC2paCredentials = true;
      preservedSignals.add('C2PA Content Credentials (caBX chunk)');
      pngCabxChunks.push(bytes.slice(offset, dataEnd + 4));
    } else if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt') {
      const decoded = textDecoder.decode(chunkData);
      const nullIdx = chunkData.indexOf(0);
      const keyword = nullIdx > 0 ? readAscii(chunkData, 0, nullIdx) : 'metadata';
      const sig = containsProvenanceOrAiSignal(decoded);

      if (sig.hasC2pa || sig.hasAiDisclosure || keyword.toLowerCase().includes('c2pa')) {
        if (sig.hasC2pa) {
          hasC2paCredentials = true;
          preservedSignals.add('C2PA provenance metadata');
        }
        if (sig.hasAiDisclosure) {
          hasAiDisclosureSignal = true;
          preservedSignals.add('AI-generated content disclosure');
        }
        const cleanedText = sanitizeXmpKeepProvenance(decoded) ?? decoded;
        pngProvenanceItxtPayloads.push({ keyword, text: cleanedText });
      } else {
        hasIptcOrComments = true;
        hasDeviceOrSoftwareInfo = true;
        strippedTagCount += 1;
        if (keyword.toLowerCase() === 'software' && !softwareTag) {
          softwareTag = decoded.slice(nullIdx + 1).trim() || null;
        }
        removedFields.add(`PNG text chunk (${keyword})`);
      }
    }

    if (type === 'IEND') break;
    offset = dataEnd + 4;
  }

  return {
    summary: {
      format: 'PNG',
      hasExif,
      hasGps,
      hasCameraInfo,
      hasDeviceOrSoftwareInfo,
      hasIptcOrComments,
      cameraMakeModel,
      softwareTag,
      dateTaken,
      gpsSummary: hasGps ? 'GPS coordinates detected & stripped' : null,
      strippedTagCount,
      removedFields: Array.from(removedFields),
      hasC2paCredentials,
      hasAiDisclosureSignal,
      preservedSignals: Array.from(preservedSignals),
    },
    preserved: {
      jpegApp11Segments: [],
      jpegProvenanceXmp: null,
      pngCabxChunks,
      pngProvenanceItxtPayloads,
    },
  };
}

function analyzeWebp(bytes: Uint8Array): MetadataAnalysisResult {
  const removedFields = new Set<string>();
  const preservedSignals = new Set<string>();
  const pngProvenanceItxtPayloads: Array<{ keyword: string; text: string }> = [];

  let hasExif = false;
  let hasGps = false;
  let hasCameraInfo = false;
  let hasDeviceOrSoftwareInfo = false;
  let hasC2paCredentials = false;
  let hasAiDisclosureSignal = false;
  let cameraMakeModel: string | null = null;
  let softwareTag: string | null = null;
  let dateTaken: string | null = null;
  let strippedTagCount = 0;

  let offset = 12; // Skip 'RIFF' + size + 'WEBP'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  while (offset + 8 <= bytes.length) {
    const fourcc = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    const dataEnd = Math.min(bytes.length, dataStart + chunkSize);

    if (fourcc === 'EXIF') {
      hasExif = true;
      const tiffStart = readAscii(bytes, dataStart, 4) === 'Exif' ? dataStart + 6 : dataStart;
      const tiffInfo = parseTiffExif(bytes, tiffStart);
      strippedTagCount += Math.max(tiffInfo.tagCount, 4);
      if (tiffInfo.hasGps) {
        hasGps = true;
        removedFields.add('GPS location coordinates');
      }
      if (tiffInfo.cameraMake || tiffInfo.cameraModel) {
        hasCameraInfo = true;
        cameraMakeModel = [tiffInfo.cameraMake, tiffInfo.cameraModel].filter(Boolean).join(' ') || null;
        removedFields.add('Camera make & model');
      }
      if (tiffInfo.software) {
        hasDeviceOrSoftwareInfo = true;
        softwareTag = tiffInfo.software;
        removedFields.add('Device & software identifiers');
      }
      if (tiffInfo.dateTaken) {
        dateTaken = tiffInfo.dateTaken;
      }
      removedFields.add('WebP EXIF metadata chunk');
    } else if (fourcc === 'XMP ') {
      const xmpText = textDecoder.decode(bytes.subarray(dataStart, dataEnd));
      const sig = containsProvenanceOrAiSignal(xmpText);
      if (sig.hasC2pa || sig.hasAiDisclosure) {
        if (sig.hasC2pa) {
          hasC2paCredentials = true;
          preservedSignals.add('C2PA provenance metadata');
        }
        if (sig.hasAiDisclosure) {
          hasAiDisclosureSignal = true;
          preservedSignals.add('AI-generated content disclosure');
        }
        const cleaned = sanitizeXmpKeepProvenance(xmpText);
        if (cleaned) {
          pngProvenanceItxtPayloads.push({ keyword: 'XML:com.adobe.xmp', text: cleaned });
        }
      } else {
        hasDeviceOrSoftwareInfo = true;
        strippedTagCount += 3;
        removedFields.add('WebP XMP metadata');
      }
    }

    offset = dataEnd + (chunkSize % 2);
  }

  let jpegProvenanceXmp: Uint8Array | null = null;
  if (pngProvenanceItxtPayloads.length > 0) {
    const prefix = textEncoder.encode('http://ns.adobe.com/xap/1.0/\0');
    const body = textEncoder.encode(pngProvenanceItxtPayloads[0].text);
    if (prefix.length + body.length <= 65530) {
      jpegProvenanceXmp = new Uint8Array(prefix.length + body.length);
      jpegProvenanceXmp.set(prefix, 0);
      jpegProvenanceXmp.set(body, prefix.length);
    }
  }

  return {
    summary: {
      format: 'WEBP',
      hasExif,
      hasGps,
      hasCameraInfo,
      hasDeviceOrSoftwareInfo,
      hasIptcOrComments: false,
      cameraMakeModel,
      softwareTag,
      dateTaken,
      gpsSummary: hasGps ? 'GPS coordinates detected & stripped' : null,
      strippedTagCount,
      removedFields: Array.from(removedFields),
      hasC2paCredentials,
      hasAiDisclosureSignal,
      preservedSignals: Array.from(preservedSignals),
    },
    preserved: {
      jpegApp11Segments: [],
      jpegProvenanceXmp,
      pngCabxChunks: [],
      pngProvenanceItxtPayloads,
    },
  };
}

export async function analyzeImageMetadata(file: File): Promise<MetadataAnalysisResult> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  // Check JPEG magic bytes FF D8 FF
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return analyzeJpeg(bytes);
  }

  // Check PNG magic bytes 89 50 4E 47
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return analyzePng(bytes);
  }

  // Check WebP magic bytes RIFF....WEBP
  if (
    bytes.length >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    return analyzeWebp(bytes);
  }

  return {
    summary: {
      format: 'UNKNOWN',
      hasExif: false,
      hasGps: false,
      hasCameraInfo: false,
      hasDeviceOrSoftwareInfo: false,
      hasIptcOrComments: false,
      cameraMakeModel: null,
      softwareTag: null,
      dateTaken: null,
      gpsSummary: null,
      strippedTagCount: 0,
      removedFields: [],
      hasC2paCredentials: false,
      hasAiDisclosureSignal: false,
      preservedSignals: [],
    },
    preserved: {
      jpegApp11Segments: [],
      jpegProvenanceXmp: null,
      pngCabxChunks: [],
      pngProvenanceItxtPayloads: [],
    },
  };
}

function buildPngItxtChunk(keyword: string, text: string): Uint8Array {
  const kwBytes = textEncoder.encode(keyword.slice(0, 79));
  const txtBytes = textEncoder.encode(text);
  // keyword + \0 + compressionFlag(0) + compressionMethod(0) + langTag(\0) + translatedKw(\0) + text
  const payloadLen = kwBytes.length + 5 + txtBytes.length;
  const chunk = new Uint8Array(12 + payloadLen);
  const view = new DataView(chunk.buffer);

  view.setUint32(0, payloadLen, false);
  chunk.set(textEncoder.encode('iTXt'), 4);

  let pos = 8;
  chunk.set(kwBytes, pos);
  pos += kwBytes.length;
  chunk[pos++] = 0; // null separator
  chunk[pos++] = 0; // uncompressed
  chunk[pos++] = 0; // compression method
  chunk[pos++] = 0; // empty language tag
  chunk[pos++] = 0; // empty translated keyword
  chunk.set(txtBytes, pos);

  const crc = crc32(chunk.subarray(4, 8 + payloadLen));
  view.setUint32(8 + payloadLen, crc, false);
  return chunk;
}

/**
 * Re-attaches preserved C2PA Content Credentials and AI-disclosure provenance
 * into a freshly canvas-encoded clean JPEG or PNG blob (which already has zero
 * personal EXIF/GPS/camera metadata).
 */
export async function injectPreservedProvenance(
  cleanBlob: Blob,
  preserved: PreservedProvenance
): Promise<Blob> {
  const hasJpegProvenance =
    preserved.jpegApp11Segments.length > 0 || preserved.jpegProvenanceXmp !== null;
  const hasPngProvenance =
    preserved.pngCabxChunks.length > 0 || preserved.pngProvenanceItxtPayloads.length > 0;

  if (cleanBlob.type === 'image/jpeg' && hasJpegProvenance) {
    const bytes = new Uint8Array(await cleanBlob.arrayBuffer());
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
      return cleanBlob;
    }

    const extraSegments: Uint8Array[] = [];
    if (preserved.jpegProvenanceXmp) {
      const len = preserved.jpegProvenanceXmp.length + 2;
      const app1 = new Uint8Array(2 + len);
      app1[0] = 0xff;
      app1[1] = 0xe1;
      app1[2] = (len >> 8) & 0xff;
      app1[3] = len & 0xff;
      app1.set(preserved.jpegProvenanceXmp, 4);
      extraSegments.push(app1);
    }

    for (const seg of preserved.jpegApp11Segments) {
      extraSegments.push(seg);
    }

    const totalExtra = extraSegments.reduce((acc, s) => acc + s.length, 0);
    const out = new Uint8Array(bytes.length + totalExtra);
    // Copy SOI (2 bytes)
    out.set(bytes.subarray(0, 2), 0);
    let cursor = 2;
    for (const seg of extraSegments) {
      out.set(seg, cursor);
      cursor += seg.length;
    }
    out.set(bytes.subarray(2), cursor);
    return new Blob([out], { type: 'image/jpeg' });
  }

  if (cleanBlob.type === 'image/png' && hasPngProvenance) {
    const bytes = new Uint8Array(await cleanBlob.arrayBuffer());
    if (bytes.length < 33) return cleanBlob;

    // Insert right after IHDR chunk (8-byte sig + 4 len + 4 'IHDR' + 13 data + 4 crc = 33 bytes)
    const ihdrEnd = 33;
    const chunks: Uint8Array[] = [...preserved.pngCabxChunks];
    for (const item of preserved.pngProvenanceItxtPayloads) {
      chunks.push(buildPngItxtChunk(item.keyword, item.text));
    }

    const totalExtra = chunks.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(bytes.length + totalExtra);
    out.set(bytes.subarray(0, ihdrEnd), 0);
    let cursor = ihdrEnd;
    for (const chunk of chunks) {
      out.set(chunk, cursor);
      cursor += chunk.length;
    }
    out.set(bytes.subarray(ihdrEnd), cursor);
    return new Blob([out], { type: 'image/png' });
  }

  return cleanBlob;
}
