const rasterDataUrl = /^data:image\/(?:png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\r\n]+$/i;

export function imageUrl(value) {
  if (rasterDataUrl.test(value)) {
    return value;
  }
  if (value.startsWith('zhiyan-image:')) {
    return /^zhiyan-image:\/\/localhost\/[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null;
  }
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.href;
    }

  } catch {
    return null;
  }
  return null;
}
