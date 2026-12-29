// ==================== APP: MULTI-FORMAT UPLOAD, PASTE, IMAGE REORDER & WORKSPACE ACTIVATION ====================
import { $, el, MAX_MB, DEFAULT_SETTINGS, toast, sha256, fastBlobFingerprint } from "../core/dom-utils.js";
import { store } from "../core/storage.js";
import {
  analyzeDocument, computeSummary, imageFileToJpeg, renderSyntheticSlideCard,
  parsePptxBytes, parseDocxBytes, parsePlainTextToPages
} from "../core/doc-extractor.js";
import { revokeUrls, getSlideImageUrl } from "../core/vision-ocr.js";
import { setStage } from "../core/studio-ui.js";
import { appState } from "../state.js";

export function createUploadController({
  initRangeSplitter,
  refreshLibraryBadge,
  syncHubToolBadges,
  getAskMeTool
}) {
  const dropEl = $("#drop");

  function renderScanSummary(sum) {
    if (!sum) { $("#scan-box").hidden = true; return; }
    $("#sc-text").textContent = sum.pureText;
    $("#sc-diag").textContent = sum.diagramText;
    $("#sc-img").textContent = sum.pureImage;
    $("#scan-ignored").textContent = sum.ignoredLogos > 0 ? `تم استبعاد ${sum.ignoredLogos} شعار متكرر تلقائياً` : "";
    $("#opt-read-diagrams").onchange = async () => {
      if (appState.picked?.job) {
        appState.picked.job.readDiagrams = $("#opt-read-diagrams").checked;
        await store.saveJob(appState.picked.job, true);
      }
    };
    $("#scan-box").hidden = false;
  }

  async function renderImageReorderStrip() {
    const box = $("#img-reorder-box");
    const list = $("#img-reorder-list");
    if (!box || !list) return;
    if (!appState.picked || appState.picked.fileKind !== "images" || appState.picked.pages <= 1) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    list.innerHTML = "";
    for (let i = 0; i < appState.picked.analyzedPages.length; i++) {
      const p = appState.picked.analyzedPages[i];
      const u = await getSlideImageUrl(appState.picked.id, p.n);
      const card = el("div", { style: "flex:0 0 110px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:10px;padding:5px;text-align:center;" },
        u ? el("img", { src: u, style: "width:100%;height:62px;object-fit:cover;border-radius:6px;" }) : null,
        el("div", { style: "font-size:11px;font-weight:700;color:var(--navy);margin:3px 0;", text: `#${p.n}` }),
        el("div", { style: "display:flex;justify-content:center;gap:4px;" },
          el("button", {
            type: "button", class: "secondary", style: "min-height:24px;padding:1px 6px;font-size:11px;",
            disabled: i === 0, text: "⇨", title: "حرّك لليمين (قبل)",
            onclick: () => swapUploadedImageOrder(i, i - 1)
          }),
          el("button", {
            type: "button", class: "secondary", style: "min-height:24px;padding:1px 6px;font-size:11px;",
            disabled: i === appState.picked.analyzedPages.length - 1, text: "⇦", title: "حرّك لليسار (بعد)",
            onclick: () => swapUploadedImageOrder(i, i + 1)
          })
        )
      );
      list.append(card);
    }
  }

  async function swapUploadedImageOrder(idxA, idxB) {
    if (!appState.picked || appState.picked.fileKind !== "images") return;
    const pages = appState.picked.analyzedPages;
    if (idxA < 0 || idxB < 0 || idxA >= pages.length || idxB >= pages.length) return;
    const nA = idxA + 1, nB = idxB + 1;
    const [imgA, imgB] = await Promise.all([store.getImage(appState.picked.id, nA), store.getImage(appState.picked.id, nB)]);
    if (imgA && imgB) {
      await Promise.all([store.putImage(appState.picked.id, nA, imgB), store.putImage(appState.picked.id, nB, imgA)]);
    }
    const tmp = pages[idxA]; pages[idxA] = pages[idxB]; pages[idxB] = tmp;
    pages.forEach((p, idx) => { p.n = idx + 1; });
    revokeUrls();
    await store.putPages(appState.picked.id, pages);
    await activateLectureWorkspace(appState.picked.job, null, pages);
    toast(`✓ تم تبديل ترتيب صورة #${nA} مع #${nB}`);
  }

  async function activateLectureWorkspace(job, blobOrBytesOpt = null, pagesOpt = null) {
    revokeUrls();
    const pages = pagesOpt || (await store.getPages(job.id)) || [];
    pages.summary = computeSummary(pages, job.ignoredLogos || 0);
    const storedFile = blobOrBytesOpt || (
      job.fileKind === "pdf" || job.fileKind === "pptx" || job.fileKind === "docx"
        ? await store.getFile(job.id)
        : null
    );

    appState.picked = {
      id: job.id,
      name: job.fileName || job.title,
      title: job.title,
      fileKind: job.fileKind || "pdf",
      isPdf: (job.fileKind || "pdf") === "pdf",
      fileBlob: storedFile instanceof Blob ? storedFile : null,
      bytes: storedFile instanceof Uint8Array ? storedFile : null,
      pages: pages.length || job.pageCount || 1,
      analyzedPages: pages,
      job
    };
    appState.picked.slides = pages.map(p => ({
      n: p.n,
      text: [(p.segments || []).map(s => s.en).join("\n"), p.ocrText || "", p.speakerNotes || ""].filter(Boolean).join("\n").trim(),
      hasDiagram: !!(p.hasDiagram || p.slideType === "pure_image")
    }));

    dropEl.classList.add("has-file");
    const kindMap = {
      pptx: "سلايد PowerPoint",
      docx: "صفحة Word",
      txt: "صفحة نصية",
      images: "صورة سلايد",
      pdf: appState.picked.pages > 120 ? "صفحة كتاب/مرجع PDF" : "صفحة PDF"
    };
    const kindLabel = kindMap[appState.picked.fileKind] || "صفحة";
    $("#file-info").textContent = `✓ ${job.title} · ${appState.picked.pages} ${kindLabel}`;
    if ($("#active-lecture-bar")) {
      $("#active-lecture-bar").hidden = false;
      $("#active-lec-title").textContent = job.title;
      $("#active-lec-meta").textContent = `${appState.picked.pages} ${kindLabel} · جاهزة لكل الأدوات الـ 5 ✓`;
    }
    if ($("#paste-trigger-wrap")) $("#paste-trigger-wrap").hidden = true;
    refreshLibraryBadge();
    $("#opt-read-diagrams").checked = job.readDiagrams !== false;
    if ($("#scan-perf-pill")) {
      const ms = job.timing?.scanMs;
      $("#scan-perf-pill").hidden = !ms;
      if (ms) $("#scan-perf-pill").textContent = `⚡ فُحص في ${(ms / 1000).toFixed(2)} ثانية`;
    }
    initRangeSplitter(appState.picked.pages);
    renderScanSummary(pages.summary);
    await renderImageReorderStrip();
    await getAskMeTool?.()?.resetForLecture(job.chatHistory);
    await syncHubToolBadges();
    setStage("#view-hub", "gallery");
  }

  async function handleFileSelect(fileList) {
    const f = fileList[0];
    const err = $("#file-error");
    err.hidden = true;
    appState.picked = null;
    revokeUrls();
    dropEl.classList.remove("has-file");
    $("#scan-box").hidden = true;
    $("#hub-vocab-strip").hidden = true;
    if ($("#active-lecture-bar")) $("#active-lecture-bar").hidden = true;
    if ($("#paste-trigger-wrap")) $("#paste-trigger-wrap").hidden = false;
    if (!f) return;

    const totalBytes = [...fileList].reduce((a, x) => a + x.size, 0);
    if (totalBytes > MAX_MB * 1048576) {
      err.textContent = `حجم الملفات (${(totalBytes / 1048576).toFixed(1)} ميجا) أكبر من الحد الأقصى ${MAX_MB} ميجا.`;
      err.hidden = false;
      return;
    }
    $("#file-info").textContent = "⚡ بنفحص الملف ونقرأ النصوص والرسومات الطبية…";
    const lname = f.name.toLowerCase();
    const scanStart = performance.now();

    try {
      if (lname.endsWith(".ppt")) {
        throw new Error("ملف .ppt قديم (Office 97-2003) — افتحه في PowerPoint واحفظه كـ .pptx أو .pdf وارفعه فوراً عشان الرسومات والنصوص تطلع كاملة.");
      }

      let lectureId, title, fileKind, fileBlob = null, analyzedPages = [], ignoredLogosCount = 0;

      if (lname.endsWith(".pdf")) {
        if (!window.pdfjsLib) throw new Error("مكتبة قراءة الـ PDF لسه بتحمل — اتأكد من الإنترنت وجرّب تاني.");
        fileBlob = f;
        lectureId = "lec_" + (await fastBlobFingerprint(f)).slice(0, 14);
        title = f.name.replace(/\.pdf$/i, "").replace(/^\d+[-_. ]+/, "").trim() || f.name;
        fileKind = "pdf";

        const existingJob = await store.getJob(lectureId);
        const existingPages = await store.getPages(lectureId);
        if (existingJob && existingPages?.length) {
          analyzedPages = existingPages;
          analyzedPages.summary = computeSummary(analyzedPages, existingJob.ignoredLogos || 0);
          await store.putFile(lectureId, fileBlob);
          await activateLectureWorkspace(existingJob, fileBlob, analyzedPages);
          toast("✓ المحاضرة/المرجع ده محفوظ عندك — رجّعنالك كل شغلك عليه فوراً!");
          return;
        }

        const docBytes = new Uint8Array(await f.arrayBuffer());
        const doc = await window.pdfjsLib.getDocument({ data: docBytes, disableAutoFetch: true }).promise;
        const pageCount = doc.numPages;
        if (pageCount > DEFAULT_SETTINGS.maxPages) {
          await doc.destroy();
          throw new Error(`الملف ${pageCount} صفحة، الحد الأقصى المدعوم ${DEFAULT_SETTINGS.maxPages} صفحة.`);
        }
        analyzedPages = await analyzeDocument(doc, n => {
          $("#file-info").textContent = pageCount > 120
            ? `⚡ فحص سريع للكتاب/المرجع… ${n} / ${pageCount} صفحة`
            : `⚡ بنفحص النصوص والجداول والرسومات… ${n} / ${pageCount}`;
        });
        ignoredLogosCount = analyzedPages.summary?.ignoredLogos || 0;
        await doc.destroy();
        await store.putFile(lectureId, fileBlob);

      } else if (lname.endsWith(".pptx")) {
        if (!window.JSZip) throw new Error("مكتبة قراءة الـ PPTX لسه بتحمل — حدّث الصفحة.");
        const ab = await f.arrayBuffer();
        fileBlob = f;
        lectureId = "lec_" + (await fastBlobFingerprint(f)).slice(0, 14);
        title = f.name.replace(/\.pptx$/i, "").replace(/^\d+[-_. ]+/, "").trim() || f.name;
        fileKind = "pptx";

        const existingJob = await store.getJob(lectureId);
        const existingPages = await store.getPages(lectureId);
        if (existingJob && existingPages?.length) {
          analyzedPages = existingPages;
          analyzedPages.summary = computeSummary(analyzedPages, existingJob.ignoredLogos || 0);
          await store.putFile(lectureId, fileBlob);
          await activateLectureWorkspace(existingJob, fileBlob, analyzedPages);
          toast("✓ رجّعنالك محاضرة الـ PowerPoint برسوماتها وشغلك المحفوظ!");
          return;
        }

        $("#file-info").textContent = "⚡ بنقرأ سلايدات الـ PowerPoint، الجداول، الرسومات المدمجة، وملاحظات الدكتور…";
        analyzedPages = await parsePptxBytes(ab, (cur, tot) => {
          $("#file-info").textContent = `⚡ قراءة سلايدات وصور الباوربوينت… ${cur} / ${tot}`;
        });
        if (!analyzedPages.length) throw new Error("ملف الـ PPTX مفيهوش سلايدات مقروءة.");
        ignoredLogosCount = analyzedPages.summary?.ignoredLogos || 0;
        await store.putFile(lectureId, fileBlob);

        for (const p of analyzedPages) {
          const blobs = p._embeddedBlobs || [];
          delete p._embeddedBlobs;
          if (analyzedPages.length <= 80 || p.n <= 40 || blobs.length > 0) {
            const cardImg = await renderSyntheticSlideCard(p.n, analyzedPages.length, p.segments, blobs, "PPTX SLIDE");
            await store.putImage(lectureId, p.n, cardImg);
          }
        }

      } else if (lname.endsWith(".docx")) {
        if (!window.JSZip) throw new Error("مكتبة قراءة الـ Word لسه بتحمل — حدّث الصفحة.");
        const ab = await f.arrayBuffer();
        fileBlob = f;
        lectureId = "lec_" + (await fastBlobFingerprint(f)).slice(0, 14);
        title = f.name.replace(/\.docx$/i, "").replace(/^\d+[-_. ]+/, "").trim() || f.name;
        fileKind = "docx";

        const existingJob = await store.getJob(lectureId);
        const existingPages = await store.getPages(lectureId);
        if (existingJob && existingPages?.length) {
          analyzedPages = existingPages;
          analyzedPages.summary = computeSummary(analyzedPages, 0);
          await activateLectureWorkspace(existingJob, fileBlob, analyzedPages);
          toast("✓ رجّعنالك ملف الـ Word المحفوظ!");
          return;
        }

        $("#file-info").textContent = "⚡ بنقرأ ملف الـ Word (.docx) وجداوله وصوره المدمجة…";
        analyzedPages = await parseDocxBytes(ab);
        if (!analyzedPages.length) throw new Error("ملف الـ Word مفيهوش نصوص أو صور مقروءة.");
        for (const p of analyzedPages) {
          const blobs = p._embeddedBlobs || [];
          delete p._embeddedBlobs;
          if (analyzedPages.length <= 80 || p.n <= 35 || blobs.length > 0) {
            const cardImg = await renderSyntheticSlideCard(p.n, analyzedPages.length, p.segments, blobs, "DOCX PAGE");
            await store.putImage(lectureId, p.n, cardImg);
          }
        }

      } else if (lname.endsWith(".txt") || lname.endsWith(".md")) {
        const rawTxt = await f.text();
        lectureId = "lec_" + (await sha256(rawTxt)).slice(0, 14);
        title = f.name.replace(/\.(txt|md)$/i, "").trim() || f.name;
        fileKind = "txt";
        analyzedPages = parsePlainTextToPages(rawTxt);
        if (!analyzedPages.length) throw new Error("الملف النصي فاضي.");
        for (const p of analyzedPages.slice(0, 60)) {
          const cardImg = await renderSyntheticSlideCard(p.n, analyzedPages.length, p.segments, [], "TEXT PAGE");
          await store.putImage(lectureId, p.n, cardImg);
        }

      } else {
        const filesArr = [...fileList]
          .filter(x => x.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(x.name))
          .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
        if (!filesArr.length) throw new Error("الصيغ المدعومة: PDF, PPTX, DOCX, TXT, أو صور (JPG/PNG/WebP).");
        if (filesArr.length > 120) throw new Error("الحد الأقصى للصور في المرة الواحدة 120 صورة.");

        const sigText = filesArr.map(x => `${x.name}:${x.size}:${x.lastModified}`).join("|");
        lectureId = "lec_" + (await sha256(sigText)).slice(0, 14);
        title = filesArr.length === 1 ? filesArr[0].name.replace(/\.[^.]+$/, "") : `محاضرة مصوّرة (${filesArr.length} صور)`;
        fileKind = "images";

        const existingJob = await store.getJob(lectureId);
        const existingPages = await store.getPages(lectureId);
        if (existingJob && existingPages?.length) {
          analyzedPages = existingPages;
          analyzedPages.summary = computeSummary(analyzedPages, 0);
          await activateLectureWorkspace(existingJob, null, analyzedPages);
          toast("✓ رجّعنالك الصور المحفوظة وشغلك عليها!");
          return;
        }

        analyzedPages = [];
        for (let i = 0; i < filesArr.length; i++) {
          $("#file-info").textContent = `⚡ ضغط وتجهيز الصور للقراءة البصرية… ${i + 1} / ${filesArr.length}`;
          const compressed = await imageFileToJpeg(filesArr[i]);
          await store.putImage(lectureId, i + 1, compressed);
          analyzedPages.push({
            n: i + 1,
            imgLabel: filesArr[i].name,
            segments: [],
            chars: 0,
            hasDiagram: true,
            slideType: "pure_image",
            needsVision: true
          });
        }
        analyzedPages.summary = computeSummary(analyzedPages, 0);
      }

      const scanMs = Math.round(performance.now() - scanStart);
      const newJob = {
        id: lectureId,
        title,
        fileName: f.name,
        fileKind,
        pageCount: analyzedPages.length,
        ignoredLogos: ignoredLogosCount,
        readDiagrams: true,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        state: "new",
        usage: [],
        timing: { scanMs },
        doneCount: 0,
        mcData: null,
        examSession: null,
        weakSlides: [],
        chatHistory: []
      };
      await store.putPages(lectureId, analyzedPages);
      await store.saveJob(newJob, true);
      await activateLectureWorkspace(newJob, fileBlob, analyzedPages);
      toast(`✓ تم فحص وتجهيز ${analyzedPages.length} صفحة في ${(scanMs / 1000).toFixed(2)} ثانية!`);
    } catch (e) {
      $("#file-info").textContent = "يدعم الكتب والمراجع لحد 1000 صفحة (200 ميجا) · PDF · PPTX · DOCX · صور · TXT";
      err.textContent = e.message || "تعذّر فتح الملف.";
      err.hidden = false;
    }
  }

  function bindUploadEvents() {
    dropEl.addEventListener("dragover", e => { e.preventDefault(); dropEl.classList.add("drag"); });
    dropEl.addEventListener("dragleave", () => dropEl.classList.remove("drag"));
    dropEl.addEventListener("drop", e => {
      e.preventDefault();
      dropEl.classList.remove("drag");
      if (e.dataTransfer.files.length) handleFileSelect(e.dataTransfer.files);
    });
    $("#file").onchange = () => { if ($("#file").files.length) handleFileSelect($("#file").files); };

    $("#btn-toggle-paste").onclick = () => {
      const box = $("#paste-lecture-box");
      box.hidden = !box.hidden;
      if (!box.hidden) $("#paste-body").focus();
    };
    $("#btn-cancel-paste").onclick = () => { $("#paste-lecture-box").hidden = true; };
    $("#btn-submit-paste").onclick = async () => {
      const rawTxt = ($("#paste-body").value || "").trim();
      if (rawTxt.length < 20) {
        toast("الصق نص المحاضرة أو التفريغ الأول (على الأقل سطرين)", "warn");
        return;
      }
      const customTitle = ($("#paste-title").value || "").trim() || `تفريغ ملصوق (${new Date().toLocaleDateString("ar-EG")})`;
      const t0 = performance.now();
      const analyzedPages = parsePlainTextToPages(rawTxt);
      if (!analyzedPages.length) {
        toast("لم يتم العثور على نص مقروء", "warn");
        return;
      }
      const lectureId = "lec_" + (await sha256(rawTxt)).slice(0, 14);
      for (const p of analyzedPages) {
        const cardImg = await renderSyntheticSlideCard(p.n, analyzedPages.length, p.segments, [], "NOTE");
        await store.putImage(lectureId, p.n, cardImg);
      }
      const newJob = {
        id: lectureId, title: customTitle, fileName: customTitle + ".txt", fileKind: "txt",
        pageCount: analyzedPages.length, readDiagrams: false, createdAt: Date.now(), updatedAt: Date.now(),
        state: "new", usage: [], timing: { scanMs: Math.round(performance.now() - t0) }, doneCount: 0,
        mcData: null, examSession: null, weakSlides: [], chatHistory: []
      };
      await store.putPages(lectureId, analyzedPages);
      await store.saveJob(newJob, true);
      $("#paste-lecture-box").hidden = true;
      $("#paste-body").value = "";
      await activateLectureWorkspace(newJob, null, analyzedPages);
      toast(`✓ تم تقسيم النص لـ ${analyzedPages.length} صفحة مذاكرة جاهزة!`);
    };
  }

  return { activateLectureWorkspace, handleFileSelect, bindUploadEvents };
}
