// ==================== CORE EXTRACT: CANVAS PAGE RENDERING & SYNTHETIC SLIDE CARDS ====================

export async function renderPage(doc, n, longEdge, quality) {
  const page = await doc.getPage(n), nat = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: longEdge / Math.max(nat.width, nat.height) });
  const c = document.createElement("canvas"); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
  const ctx = c.getContext("2d"); ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const jpeg = await new Promise((res, rej) => c.toBlob(b => b ? b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }) : rej(new Error("canvas")), "image/jpeg", quality));
  page.cleanup();
  return { jpeg, width: Math.ceil(vp.width), height: Math.ceil(vp.height) };
}

// Compress uploaded Image File or Blob into JPEG Uint8Array
export async function imageFileToJpeg(fileOrBlob, longEdge = 1150, quality = 0.80) {
  const bmpUrl = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = bmpUrl;
    });
    const scale = Math.min(1, longEdge / Math.max(img.naturalWidth || 800, img.naturalHeight || 600));
    const w = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 600) * scale));
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const jpeg = await new Promise((res, rej) => c.toBlob(b => b ? b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }) : rej(new Error("img")), "image/jpeg", quality));
    return { jpeg, width: w, height: h };
  } finally {
    URL.revokeObjectURL(bmpUrl);
  }
}

// Render Composite HD Visual Slide Card for PPTX / DOCX / TXT
export async function renderSyntheticSlideCard(slideNum, totalSlides, segments, embeddedBlobs = [], badgePrefix = "SLIDE") {
  const w = 1120, h = 630;
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, w, h);
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0, "#092D44"); grad.addColorStop(0.6, "#0E9DB6"); grad.addColorStop(1, "#6366F1");
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, 10);

  ctx.fillStyle = "#F0F6FA"; ctx.fillRect(0, 10, w, 58);
  ctx.fillStyle = "#092D44"; ctx.font = "bold 22px 'Segoe UI', Tahoma, sans-serif";
  ctx.textAlign = "left";
  const titleSeg = segments.find(s => s.kind === "title") || segments[0];
  ctx.fillText((titleSeg ? titleSeg.en : `Slide ${slideNum}`).slice(0, 68), 28, 47);
  ctx.fillStyle = "#0E9DB6"; ctx.font = "bold 15px 'Segoe UI', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`${badgePrefix} ${slideNum} / ${totalSlides}`, w - 28, 45);

  const decodedImgs = [];
  for (const blob of (embeddedBlobs || []).slice(0, 2)) {
    const u = URL.createObjectURL(blob);
    try {
      const im = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = u;
      });
      if ((im.naturalWidth || 0) >= 24 && (im.naturalHeight || 0) >= 24) decodedImgs.push(im);
    } catch {} finally {
      URL.revokeObjectURL(u);
    }
  }

  const bodySegs = segments.filter(s => s !== titleSeg);
  const hasImages = decodedImgs.length > 0;
  const hasBodyText = bodySegs.length > 0;

  if (hasImages && !hasBodyText) {
    const cols = decodedImgs.length;
    const cellW = Math.floor((w - 64 - (cols - 1) * 16) / cols);
    const cellH = h - 104;
    decodedImgs.forEach((im, idx) => {
      const sc = Math.min(cellW / im.naturalWidth, cellH / im.naturalHeight);
      const dw = Math.round(im.naturalWidth * sc), dh = Math.round(im.naturalHeight * sc);
      const dx = 32 + idx * (cellW + 16) + Math.round((cellW - dw) / 2);
      const dy = 84 + Math.round((cellH - dh) / 2);
      ctx.drawImage(im, dx, dy, dw, dh);
    });
  } else {
    const textMaxW = hasImages ? Math.floor(w * 0.52) - 40 : (w - 64);
    ctx.textAlign = "left";
    let y = 104;
    for (const sg of bodySegs.slice(0, 12)) {
      if (y > h - 34) break;
      ctx.fillStyle = sg.kind === "label" ? "#0E9DB6" : "#14324A";
      ctx.font = (sg.kind === "label" ? "bold 18px" : "600 16.5px") + " 'Segoe UI', Tahoma, sans-serif";
      const words = ("• " + sg.en).split(/\s+/);
      let line = "";
      for (const wd of words) {
        const test = line ? line + " " + wd : wd;
        if (ctx.measureText(test).width > textMaxW && line) {
          ctx.fillText(line, 30, y); y += 24; line = "   " + wd;
          if (y > h - 30) break;
        } else line = test;
      }
      if (line && y <= h - 26) { ctx.fillText(line, 30, y); y += 29; }
    }

    if (hasImages) {
      const rightX = Math.floor(w * 0.54);
      const rightW = w - rightX - 26;
      const availH = h - 98;
      ctx.fillStyle = "#F8FAFC";
      ctx.strokeStyle = "#CBD5E1";
      ctx.lineWidth = 1.5;
      ctx.fillRect(rightX, 80, rightW, availH);
      ctx.strokeRect(rightX, 80, rightW, availH);

      const eachH = Math.floor((availH - 16 - (decodedImgs.length - 1) * 10) / decodedImgs.length);
      decodedImgs.forEach((im, idx) => {
        const boxW = rightW - 16;
        const sc = Math.min(boxW / im.naturalWidth, eachH / im.naturalHeight);
        const dw = Math.round(im.naturalWidth * sc), dh = Math.round(im.naturalHeight * sc);
        const dx = rightX + 8 + Math.round((boxW - dw) / 2);
        const dy = 88 + idx * (eachH + 10) + Math.round((eachH - dh) / 2);
        ctx.drawImage(im, dx, dy, dw, dh);
      });
    }
  }

  const jpeg = await new Promise(res => c.toBlob(b => b.arrayBuffer().then(a => { c.width = c.height = 0; res(new Uint8Array(a)); }), "image/jpeg", 0.80));
  return { jpeg, width: w, height: h };
}
