export const MAX_ICON_BYTES = 512 * 1024;

function imageMime(bytes) {
  if (!bytes.length || bytes.length > MAX_ICON_BYTES) {
    throw new Error('图标文件须在 1 字节至 512 KB 之间');
  }
  const startsWith = signature => signature.every((value, index) => bytes[index] === value);
  if (startsWith([137, 80, 78, 71, 13, 10, 26, 10])) {
    return 'image/png';
  }
  if (startsWith([255, 216, 255])) {
    return 'image/jpeg';
  }
  const header = new TextDecoder().decode(bytes.subarray(0, 12));
  if (/^GIF8[79]a/.test(header)) {
    return 'image/gif';
  }
  if (header.startsWith('RIFF') && header.slice(8) === 'WEBP') {
    return 'image/webp';
  }
  if (startsWith([0, 0, 1, 0])) {
    return 'image/x-icon';
  }
  const text = new TextDecoder().decode(bytes);
  if (/^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/u.test(text)) {
    return 'image/svg+xml';
  }
  throw new Error('仅支持 PNG、JPEG、GIF、WebP、ICO 和 SVG 图标');
}

export function imageIconFromBytes(bytes) {
  const mime = imageMime(bytes);
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  }
  return { type: 'image', data_url: `data:${mime};base64,${btoa(binary)}` };
}

export function validateImageIcon(icon) {
  const match = typeof icon.data_url === 'string'
    && /^data:(image\/(?:png|jpeg|gif|webp|x-icon|svg\+xml));base64,([A-Za-z0-9+/]+={0,2})$/.exec(icon.data_url);
  if (!match || match[2].length > Math.ceil(MAX_ICON_BYTES / 3) * 4) {
    throw new Error('图标图片数据无效或超过 512 KB');
  }
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (imageMime(bytes) !== match[1]) {
    throw new Error('图标图片类型与内容不符');
  }
}
