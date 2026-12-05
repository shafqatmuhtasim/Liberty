/* Scenery comes from the owner's picks on backgrounds.supply, inlined at build time.
   Each image is exposed as a CSS variable, plus a pre-blurred copy for the glass panels. */
const Scene = (() => {
  const W = 2000, H = 1121;

  const blobUrl = (dataUrl) => {
    const [head, body] = dataUrl.split(',');
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: head.slice(5, head.indexOf(';')) }));
  };

  function grainTile() {
    const c = document.createElement('canvas');
    c.width = c.height = 180;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(180, 180);
    let seed = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = (seed % 2) * 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = (seed >> 8) % 11;
    }
    ctx.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function load() {
    const style = document.documentElement.style;
    style.setProperty('--grain', `url(${grainTile()})`);
    for (const [id, { src, blur }] of Object.entries(BACKGROUNDS)) {
      style.setProperty(`--scene-${id}`, `url(${blobUrl(src)})`);
      style.setProperty(`--blur-${id}`, `url(${blur})`);
    }
  }

  return { load, W, H };
})();
